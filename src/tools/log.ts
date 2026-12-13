/**
 * `era_log_diagnose`: turn one Emuera log into a bounded diagnostic report.
 *
 * The report is deliberately small. Engine logs can reach several megabytes and
 * their body is gameplay output (real dialogue and status dumps), so the tool
 * never returns body text — only the count — and caps diagnostics, snippet
 * lines and identifier rankings before rendering.
 *
 * @module dsh-era-harness/tools/log
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import { parseLog } from '../domain/log/parser.ts'
import { summarizeDiagnostics } from '../domain/log/taxonomy.ts'
import type { Diagnostic, FatalError } from '../domain/log/types.ts'
import { readTextFile } from '../domain/read-erb.ts'

/** Default number of diagnostics rendered in one report. */
const DEFAULT_MAX_DIAGNOSTICS = 20
/** Maximum source lines quoted per diagnostic. */
const MAX_SNIPPET_LINES = 3
/** Maximum characters kept from one quoted source line. */
const MAX_SNIPPET_CHARS = 160
/** Maximum identifiers shown in the ranking. */
const MAX_IDENTIFIERS = 10
/** Maximum files shown in the ranking. */
const MAX_FILES = 8
/** Maximum fatal detail lines kept in the canonical payload. */
const MAX_FATAL_DETAIL_LINES = 20
/** Maximum characters kept from one fatal detail line or message. */
const MAX_FATAL_TEXT_CHARS = 240
/** Upper bound for one report's listed diagnostics. */
const MAX_DIAGNOSTICS = 100

/** One diagnostic as rendered and returned. */
export interface ReportedDiagnostic {
  severity: number
  kind: string
  file: string
  line: number
  message: string
  identifier?: string
  functionName?: string
  argIndex?: number
  snippet: string[]
}

/** Everything one diagnosis call returns. */
export interface LogDiagnosis {
  path: string
  encoding: string
  bom: boolean
  bytes: number
  truncated: boolean
  diagnosticCount: number
  returnedCount: number
  moreDiagnostics: boolean
  engine: string | null
  variant: string | null
  byKind: Record<string, number>
  bySeverity: Record<string, number>
  byIdentifier: Array<{ identifier: string; count: number }>
  byFile: Array<{ file: string; count: number }>
  diagnostics: ReportedDiagnostic[]
  fatal: FatalError | null
  outputLineCount: number
  session: Record<string, number | boolean>
}

const DIAGNOSTIC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    severity: { type: 'number' },
    kind: { type: 'string' },
    file: { type: 'string' },
    line: { type: 'number' },
    message: { type: 'string' },
    identifier: { type: 'string' },
    functionName: { type: 'string' },
    argIndex: { type: 'number' },
    snippet: { type: 'array', items: { type: 'string' } },
  },
} as const

const FATAL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    engine: { type: 'string' },
    exceptionClass: { type: 'string' },
    exceptionMessage: { type: 'string' },
    detailLines: { type: 'array', items: { type: 'string' } },
  },
} as const

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    path: { type: 'string' },
    encoding: { type: 'string' },
    bom: { type: 'boolean' },
    bytes: { type: 'number' },
    truncated: { type: 'boolean' },
    diagnosticCount: { type: 'number' },
    returnedCount: { type: 'number' },
    moreDiagnostics: { type: 'boolean' },
    engine: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    variant: { oneOf: [{ type: 'string' }, { type: 'null' }] },
    byKind: { type: 'object', additionalProperties: true },
    bySeverity: { type: 'object', additionalProperties: true },
    byIdentifier: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { identifier: { type: 'string' }, count: { type: 'number' } },
      },
    },
    byFile: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { file: { type: 'string' }, count: { type: 'number' } },
      },
    },
    diagnostics: { type: 'array', items: DIAGNOSTIC_SCHEMA },
    fatal: { oneOf: [FATAL_SCHEMA, { type: 'null' }] },
    outputLineCount: { type: 'number' },
    session: { type: 'object', additionalProperties: true },
  },
} as const

/**
 * Shorten an engine-printed path to its last two segments.
 * @param file - path as printed by the engine.
 * @returns the shortened path.
 */
function shortPath(file: string): string {
  const parts = file.split(/[\\/]/).filter(part => part !== '')
  return parts.slice(-2).join('\\')
}

/**
 * Clip one snippet line.
 * @param line - raw source line.
 * @returns the line, shortened when long.
 */
function clip(line: string): string {
  return line.length > MAX_SNIPPET_CHARS ? `${line.slice(0, MAX_SNIPPET_CHARS)}…` : line
}

/** Shorten one fatal-block field without letting a body dump into the payload. */
function clipFatalText(value: string): string {
  return value.length > MAX_FATAL_TEXT_CHARS ? `${value.slice(0, MAX_FATAL_TEXT_CHARS)}…` : value
}

/**
 * Cap the fatal block returned to the model. The parser deliberately keeps all
 * lines after the fatal header for diagnosis, but that tail can contain a body
 * dump; the canonical payload must stay bounded for the same reason the body
 * counter exists.
 *
 * @param fatal - raw parsed block, or null.
 * @returns bounded block, or null.
 */
export function capFatalError(fatal: FatalError | null): FatalError | null {
  if (fatal === null) return null
  return {
    engine: clipFatalText(fatal.engine),
    exceptionClass: clipFatalText(fatal.exceptionClass),
    exceptionMessage: clipFatalText(fatal.exceptionMessage),
    detailLines: fatal.detailLines.slice(0, MAX_FATAL_DETAIL_LINES).map(clipFatalText),
  }
}

/**
 * Convert a parsed diagnostic into the reported shape.
 * @param diag - parsed diagnostic.
 * @param snippets - whether to quote source lines.
 * @returns the reported diagnostic.
 */
function toReported(diag: Diagnostic, snippets: boolean): ReportedDiagnostic {
  const out: ReportedDiagnostic = {
    severity: diag.severity,
    kind: diag.kind,
    file: diag.file,
    line: diag.line,
    message: diag.message,
    snippet: snippets ? diag.sourceLines.slice(0, MAX_SNIPPET_LINES).map(clip) : [],
  }
  if (diag.identifier !== undefined) out.identifier = diag.identifier
  if (diag.functionName !== undefined) out.functionName = diag.functionName
  if (diag.argIndex !== undefined) out.argIndex = diag.argIndex
  return out
}

/**
 * Build the model-facing diagnosis.
 * @param path - absolute log path.
 * @param text - decoded log text.
 * @param facts - encoding facts from the read.
 * @param maxDiagnostics - how many diagnostics to include.
 * @param snippets - whether to quote source lines.
 * @returns the bounded diagnosis.
 */
export function diagnoseLog(
  path: string,
  text: string,
  facts: { encoding: string; bom: boolean; bytes: number; truncated: boolean },
  maxDiagnostics: number,
  snippets: boolean,
): LogDiagnosis {
  const parsed = parseLog(text)
  const summary = summarizeDiagnostics(parsed.diagnostics)
  const shown = parsed.diagnostics.slice(0, maxDiagnostics)
  const session: Record<string, number | boolean> = {}
  for (const [key, value] of Object.entries(parsed.session)) {
    if (value !== undefined) session[key] = value
  }
  return {
    path,
    encoding: facts.encoding,
    bom: facts.bom,
    bytes: facts.bytes,
    truncated: facts.truncated,
    diagnosticCount: summary.total,
    returnedCount: shown.length,
    moreDiagnostics: summary.total > shown.length,
    engine: parsed.engine === null ? null : clipFatalText(parsed.engine.raw),
    variant: parsed.variant === null ? null : clipFatalText(`${parsed.variant.name} ${parsed.variant.version}`),
    byKind: summary.byKind,
    bySeverity: summary.bySeverity,
    byIdentifier: summary.byIdentifier.slice(0, MAX_IDENTIFIERS),
    byFile: summary.byFile.slice(0, MAX_FILES),
    diagnostics: shown.map(d => toReported(d, snippets)),
    fatal: capFatalError(parsed.fatalError),
    outputLineCount: parsed.outputLineCount,
    session,
  }
}

/**
 * Render one diagnosis as compact text.
 * @param report - the bounded diagnosis.
 * @returns the text the model reads.
 */
export function formatLogReport(report: LogDiagnosis): string {
  const parts = [
    `${report.encoding}${report.bom ? ' (BOM)' : ''}`,
    `${report.bytes} bytes`,
    `${report.diagnosticCount} diagnostics`,
  ]
  if (report.engine !== null) parts.push(`engine ${report.engine}`)
  if (report.variant !== null) parts.push(`variant ${report.variant}`)
  if (report.truncated) parts.push('TRUNCATED')
  const lines: string[] = [`${report.path} — ${parts.join(', ')}`]

  if (report.fatal !== null) {
    lines.push(
      '',
      `FATAL ${report.fatal.exceptionClass}: ${report.fatal.exceptionMessage}`,
      ...report.fatal.detailLines.slice(0, 5).map(l => `  ${l}`),
    )
  }

  const kinds = Object.entries(report.byKind).sort((a, b) => b[1] - a[1])
  if (kinds.length > 0) {
    lines.push('', `kinds: ${kinds.map(([kind, n]) => `${kind}×${n}`).join(', ')}`)
  }

  const severities = Object.entries(report.bySeverity).sort((a, b) => Number(a[0]) - Number(b[0]))
  if (severities.length > 0) {
    lines.push(`severity: ${severities.map(([lv, n]) => `Lv${lv}×${n}`).join(', ')}`)
  }

  if (report.byIdentifier.length > 0) {
    lines.push(`identifiers: ${report.byIdentifier.map(i => `${i.identifier}×${i.count}`).join(', ')}`)
  }

  if (report.byFile.length > 0) {
    lines.push(`files: ${report.byFile.map(f => `${shortPath(f.file)}×${f.count}`).join(', ')}`)
  }

  if (report.diagnostics.length > 0) {
    lines.push('', 'diagnostics:')
    for (const d of report.diagnostics) {
      const detail = d.identifier ?? d.functionName ?? (d.argIndex === undefined ? '' : `arg ${d.argIndex}`)
      lines.push(
        `[Lv${d.severity}] ${d.file}:${d.line} ${d.kind}${detail === '' ? '' : ` (${detail})`} — ${d.message}`,
      )
      for (const s of d.snippet) lines.push(`    ${s}`)
    }
  }

  if (report.moreDiagnostics) {
    lines.push('', `… ${report.diagnosticCount - report.returnedCount} more diagnostics not shown`)
  }

  if (report.outputLineCount > 0) {
    lines.push('', `${report.outputLineCount} body lines omitted (gameplay output)`)
  }

  const sess = Object.entries(report.session)
  if (sess.length > 0) {
    lines.push('', `session: ${sess.map(([k, v]) => `${k}=${v}`).join(', ')}`)
  }

  return lines.join('\n')
}

/**
 * Register the log tool on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerLogTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_log_diagnose',
    description:
      'Diagnose one Emuera engine log (emuera.log or YYYYMMDD-HHMMSS.log). '
      + 'Detects the encoding, parses the engine and variant headers, classifies every 警告LvN '
      + 'diagnostic, extracts the fatal error block, and summarises counts by kind, severity and '
      + 'identifier. Gameplay body text is never returned — only how many lines were skipped.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path to the log file' },
      maxDiagnostics: { type: 'number', description: 'How many diagnostics to list; default 20' },
      snippets: { type: 'boolean', description: 'Quote up to 3 source lines per diagnostic; default true' },
      maxBytes: { type: 'number', description: 'Byte cap for this read; defaults to config.maxLogBytes (4194304)' },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: formatLogReport(value as unknown as LogDiagnosis) }],
    },
    async execute(args, exec) {
      const cap = args.maxBytes ?? config.maxLogBytes
      if (!Number.isFinite(cap) || cap <= 0) {
        throw new ToolArgsError(['maxBytes: must be a positive number'])
      }
      const limit = args.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS
      if (!Number.isFinite(limit) || limit <= 0 || limit > MAX_DIAGNOSTICS) {
        throw new ToolArgsError([`maxDiagnostics: must be between 1 and ${MAX_DIAGNOSTICS}`])
      }
      const read = await readTextFile(args.path, {
        maxBytes: Math.floor(cap),
        ...(exec.signal ? { signal: exec.signal } : {}),
      })
      return diagnoseLog(
        read.path,
        read.text,
        { encoding: read.encoding, bom: read.bom, bytes: read.bytes, truncated: read.truncated },
        Math.floor(limit),
        args.snippets ?? true,
      )
    },
  }))
}
