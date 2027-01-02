/**
 * `era_edit_erb`: replace a line range of one ERB file, safely.
 *
 * The tool only edits the lines the model names, re-encodes with the file's own
 * encoding, backs up the previous bytes, and returns a small diff. `dryRun` runs
 * every check except the write — including the CP932 encodability check, which is
 * where a stray emoji or a full-width tilde would otherwise corrupt a file.
 *
 * @module dsh-era-harness/tools/edit
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import { planLineEdit } from '../domain/edit-erb.ts'
import type { LineEditPlan } from '../domain/edit-erb.ts'
import { encodeAs } from '../domain/encode.ts'
import { classifyEraPath, effectiveGameRoot } from '../domain/identity.ts'
import { lintWarnings } from '../domain/lint/erb-lint.ts'
import { ERA_ERROR_CODES, EraFileError, readTextFile } from '../domain/read-erb.ts'
import { structureWarnings } from '../domain/structure.ts'
import { writeErbText } from '../domain/write-erb.ts'

/** Ceiling for a read-then-edit cycle. */
const EDIT_READ_BYTES = 32 * 1024 * 1024
/** Context lines shown around the edit in the diff. */
const DIFF_CONTEXT = 2
/** Maximum diff rows returned. */
const MAX_DIFF_LINES = 40

/** One diff row. */
export interface DiffRow {
  /** ` ` context, `-` removed, `+` added. */
  sign: ' ' | '-' | '+'
  /** Line number in the old file (context and removals). */
  oldLine: number | null
  /** Line number in the new file (context and additions). */
  newLine: number | null
  text: string
}

/**
 * Split text into lines the same way the read tool numbers them.
 * @param text - decoded text.
 * @returns line strings, without the phantom empty line a trailing newline creates.
 */
function toLines(text: string): string[] {
  if (text === '') return []
  const lines = text.split(/\r\n|\n|\r/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/**
 * Build a compact diff around one planned edit.
 * @param before - text before the edit.
 * @param plan - the plan.
 * @returns diff rows, capped.
 */
export function buildEditDiff(before: string, plan: LineEditPlan): DiffRow[] {
  const oldLines = toLines(before)
  const newLines = toLines(plan.text)
  const from = plan.startLine
  const removed = plan.replacedLines
  const inserted = plan.insertedLines
  const contextBefore = Math.max(0, from - 1 - DIFF_CONTEXT)
  const rows: DiffRow[] = []

  const pushContext = (oldIndex: number, newIndex: number): void => {
    if (rows.length >= MAX_DIFF_LINES) return
    rows.push({ sign: ' ', oldLine: oldIndex + 1, newLine: newIndex + 1, text: oldLines[oldIndex] ?? '' })
  }

  for (let offset = contextBefore; offset < from - 1; offset++) {
    pushContext(offset, offset)
  }
  for (let offset = 0; offset < removed && rows.length < MAX_DIFF_LINES; offset++) {
    rows.push({ sign: '-', oldLine: from + offset, newLine: null, text: oldLines[from - 1 + offset] ?? '' })
  }
  for (let offset = 0; offset < inserted && rows.length < MAX_DIFF_LINES; offset++) {
    rows.push({ sign: '+', oldLine: null, newLine: from + offset, text: newLines[from - 1 + offset] ?? '' })
  }
  const afterOld = from - 1 + removed
  const afterNew = from - 1 + inserted
  const trailing = Math.min(DIFF_CONTEXT, Math.max(0, oldLines.length - afterOld))
  for (let offset = 0; offset < trailing && rows.length < MAX_DIFF_LINES; offset++) {
    pushContext(afterOld + offset, afterNew + offset)
  }
  return rows
}

/**
 * Render a diff for the model.
 * @param rows - diff rows.
 * @returns compact text.
 */
export function formatDiff(rows: readonly DiffRow[]): string {
  return rows.map((row) => {
    const number = row.sign === '+' ? row.newLine : row.oldLine
    return `${row.sign}${String(number ?? 0).padStart(6)}| ${row.text}`
  }).join('\n')
}

/**
 * Refuse to edit a file that was only partially read.
 *
 * `readTextFile` truncates at a byte cap; writing that text back would delete the
 * tail of the file, so this guard runs before any planning.
 *
 * @param read - result of the read.
 * @param limit - the cap used for the read, for the message.
 * @throws EraFileError with `ERA_EDIT_TOO_LARGE`.
 */
export function assertFullyRead(read: { path: string; truncated: boolean }, limit: number): void {
  if (!read.truncated) return
  throw new EraFileError(
    `${read.path} is larger than ${limit} bytes; refusing to edit a partially read file`,
    'ERA_EDIT_TOO_LARGE',
  )
}

/**
 * Register the edit tool on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerEditTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_edit_erb',
    description:
      'Replace a line range in one .erb file and write it back with the SAME encoding and BOM '
      + '(CP932 stays CP932, a BOM file keeps exactly one BOM). The previous bytes are backed up '
      + 'first and the path is returned. Use lineCount 0 to insert, and dryRun true to check the '
      + 'change — including whether every character is representable in CP932 — without writing. '
      + 'If the target crosses the current identity or approval is enabled, dsh pauses for user '
      + 'approval before this body runs; a successful write means approval was satisfied.',
    parameters: {
      path: { type: 'string', required: true, description: 'Absolute path to the .erb file' },
      startLine: { type: 'number', required: true, description: '1-based first line to replace' },
      lineCount: { type: 'number', description: 'How many existing lines to replace; 0 inserts, default 1' },
      text: { type: 'string', required: true, description: 'Replacement text; empty string deletes the lines' },
      dryRun: { type: 'boolean', description: 'Run every check but do not write; default false' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          encoding: { type: 'string' },
          bom: { type: 'boolean' },
          eol: { type: 'string' },
          startLine: { type: 'number' },
          endLine: { type: 'number' },
          replacedLines: { type: 'number' },
          insertedLines: { type: 'number' },
          totalLinesBefore: { type: 'number' },
          totalLinesAfter: { type: 'number' },
          bytesBefore: { type: 'number' },
          bytesAfter: { type: 'number' },
          written: { type: 'boolean' },
          unchanged: { type: 'boolean' },
          backupPath: { type: 'json' },
          sha256: { type: 'string' },
          verified: { type: 'boolean' },
          diff: { type: 'array', items: { type: 'string' } },
          warnings: { type: 'array', items: { type: 'string' } },
          identity: { type: 'string' },
          scope: { type: 'string' },
          approval: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const range = value.replacedLines === 0
          ? `insert at line ${value.startLine} (${value.insertedLines} lines)`
          : `replace lines ${value.startLine}-${value.endLine} (${value.replacedLines} → ${value.insertedLines} lines)`
        const head = `${value.path} — ${value.encoding}${value.bom ? ' (BOM)' : ''}, eol ${value.eol}, ${range}`
          + `, ${value.totalLinesBefore} → ${value.totalLinesAfter} lines`
          + `, ${value.bytesBefore} → ${value.bytesAfter} bytes`
          + (value.written ? (value.unchanged === true ? ' [unchanged, file not rewritten]' : '') : ' [DRY RUN, not written]')
        const lines = [head]
        if (value.backupPath !== null && value.backupPath !== undefined) {
          lines.push(`backup: ${String(value.backupPath)}`)
        }
        if (value.verified === true && value.sha256 !== undefined) {
          lines.push(`verified: sha256 ${value.sha256.slice(0, 12)}… (read back from disk)`)
        }
        if (value.diff !== undefined && value.diff.length > 0) lines.push('', 'diff:', ...value.diff)
        if (value.warnings !== undefined && value.warnings.length > 0) {
          lines.push('', 'warnings (write still applied; structure pairing, {} continuation and semantic lint):', ...value.warnings)
        }
        if (value.identity !== undefined && value.scope !== undefined) {
          lines.push('', `identity: ${value.identity} → ${value.scope}`)
        }
        if (value.approval === 'satisfied-before-write') {
          lines.push('approval: satisfied before this body ran (cross-identity or approval policy was in effect)')
        } else if (value.approval === 'not-required') {
          lines.push('approval: not required by this preset')
        }
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      if (!args.path.toLowerCase().endsWith('.erb')) {
        throw new EraFileError(`Not an ERB file: ${args.path}`, ERA_ERROR_CODES.NOT_ERB)
      }
      const lineCount = args.lineCount ?? 1
      if (!Number.isFinite(lineCount) || lineCount < 0) {
        throw new ToolArgsError(['lineCount: must be 0 or greater'])
      }
      const read = await readTextFile(args.path, {
        maxBytes: EDIT_READ_BYTES,
        ...(exec.signal ? { signal: exec.signal } : {}),
      })
      assertFullyRead(read, EDIT_READ_BYTES)

      let plan: LineEditPlan
      try {
        plan = planLineEdit(read.text, args.startLine, Math.floor(lineCount), args.text)
      } catch (error) {
        throw new ToolArgsError([(error as Error).message])
      }

      // Validate encodability before touching the disk, so `dryRun` is a real check.
      let bytesAfter: number
      try {
        bytesAfter = encodeAs(plan.text, read.encoding, read.bom).byteLength
      } catch (error) {
        const code = (error as Error & { code?: string }).code ?? 'ERA_WRITE_FAILED'
        throw new EraFileError((error as Error).message, code, { cause: error })
      }
      if (bytesAfter > EDIT_READ_BYTES) {
        throw new EraFileError(
          `${read.path} would grow to ${bytesAfter} bytes; the edit ceiling is ${EDIT_READ_BYTES} bytes`,
          'ERA_EDIT_TOO_LARGE',
        )
      }

      const diff = formatDiff(buildEditDiff(read.text, plan))
      const warnings = structureWarnings(read.text, plan.text).map(warning => warning.message)
      warnings.push(
        ...lintWarnings(read.text, plan.text).map(finding => finding.message),
      )
      const root = effectiveGameRoot(config.gameRoot, read.path)
      const scope = classifyEraPath(root, read.path, config.personaRoots)
      const crossScope =
        (config.identity === 'self' && scope === 'persona')
        || (config.identity === 'persona' && scope === 'self')
      const approvalRequired = crossScope || config.requireWriteApproval
      const base = {
        path: read.path,
        encoding: read.encoding,
        bom: read.bom,
        eol: plan.eol,
        startLine: plan.startLine,
        endLine: plan.endLine,
        replacedLines: plan.replacedLines,
        insertedLines: plan.insertedLines,
        totalLinesBefore: plan.totalLinesBefore,
        totalLinesAfter: plan.totalLinesAfter,
        bytesBefore: read.bytes,
        bytesAfter,
        diff: diff === '' ? [] : diff.split('\n'),
        warnings,
        identity: config.identity,
        scope,
        approval: 'not-run',
      }

      if (args.dryRun === true) {
        return { ...base, written: false, unchanged: plan.text === read.text, backupPath: null }
      }

      const outcome = await writeErbText(
        read.path,
        plan.text,
        { encoding: read.encoding, bom: read.bom },
        {
          expectedSha256: read.sha256,
          ...(exec.signal ? { signal: exec.signal } : {}),
        },
      )
      return {
        ...base,
        written: true,
        unchanged: outcome.unchanged,
        bytesAfter: outcome.bytes,
        backupPath: outcome.backupPath,
        sha256: outcome.sha256,
        verified: outcome.verified,
        approval: approvalRequired ? 'satisfied-before-write' : 'not-required',
      }
    },
  }))
}
