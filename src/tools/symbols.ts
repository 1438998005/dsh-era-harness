/**
 * `era_symbols`: query the project-wide ERB symbol index.
 *
 * The model reads one file at a time, so it cannot answer "who calls this",
 * "does this function already exist" or "what breaks if I rename it" by
 * reading. This tool builds the whole picture once and answers from it.
 *
 * Every action is read-only and bounded: an index of 120,000 functions is
 * summarised by counts, and only the rows the caller asked for come back.
 *
 * @module dsh-era-harness/tools/symbols
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import { isAbsolute } from 'node:path'
import type { Config } from '../config.ts'
import { symbolDiagnostics, NEVER_CALLED_NOTE } from '../domain/symbols/diagnostics.ts'
import type { BuiltinOverrideRow, DuplicateFunctionRow, NeverCalledRow } from '../domain/symbols/diagnostics.ts'
import { buildSymbolIndex, lookup, referencesByFile, unresolvedReferences } from '../domain/symbols/index.ts'
import type { SymbolDefinition, SymbolIndex } from '../domain/symbols/types.ts'
import { describeBuiltin, findBuiltin } from '../domain/reference/builtins.ts'
import { sessionWorkspace } from './game.ts'

/** Default rows for `refs`. */
const DEFAULT_REF_LIMIT = 100
/** Default rows for `list`. */
const DEFAULT_LIST_LIMIT = 50
/** Default rows for `unresolved`. */
const DEFAULT_UNRESOLVED_LIMIT = 50
/** Hard ceiling for any row list. */
const MAX_ROWS = 500
/** Files listed by `find`. */
const MAX_BY_FILE = 15

/** Symbol kinds accepted by `list`. */
const KINDS = ['function', 'expression-function', 'expression-string-function', 'label', 'macro'] as const

/** One row of the `find` summary. */
interface FileCount {
  file: string
  count: number
}

/** The value every action returns; unused fields stay empty. */
interface SymbolsReport {
  action: string
  root: string
  builtAt: string
  fileCount: number
  reReadFiles: number
  codeLines: number
  scanMs: number
  functionCount: number
  labelCount: number
  macroCount: number
  referenceCount: number
  formedCalls: number
  unresolvedCount: number
  pluginDlls: number
  pluginMethodCount: number
  pluginDir: string
  /** Case-folded key that was looked up, for `find` and `refs`. */
  key: string
  /** True when a statement references the name but nothing defines it. */
  missing: boolean
  definitions: SymbolDefinition[]
  definitionTotal: number
  /** Rows skipped by `list`. */
  offset: number
  references: Array<{ kind: string; via: string; file: string; line: number }>
  referenceTotal: number
  /** Reference counts per kind, over every reference, not just the shown rows. */
  byKind: FileCount[]
  byFile: FileCount[]
  unresolved: Array<{ name: string; via: string; file: string; line: number }>
  /** `lint` action only: load-warning style diagnostics. */
  duplicates: DuplicateFunctionRow[]
  builtinOverrides: BuiltinOverrideRow[]
  neverCalled: NeverCalledRow[]
  notes: string[]
}

/**
 * Sum every reference list once, for the index-wide counters.
 * @param index - a built index.
 * @returns total references and total unresolved statement references.
 */
function countReferences(index: SymbolIndex): { total: number; unresolved: number } {
  let total = 0
  for (const list of index.functionRefs.values()) total += list.length
  for (const list of index.labelRefs.values()) total += list.length
  return { total, unresolved: unresolvedReferences(index, Number.MAX_SAFE_INTEGER).length }
}

/**
 * Count references per kind, labelled the way the render shows them.
 * @param references - every reference to one symbol.
 * @returns counts, largest first.
 */
function referencesByKind(references: ReadonlyArray<{ kind: string; via: string }>): FileCount[] {
  const counts = new Map<string, number>()
  for (const reference of references) {
    const label = reference.via === '' ? 'expression' : reference.via
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([file, count]) => ({ file, count }))
    .sort((a, b) => b.count - a.count || (a.file < b.file ? -1 : 1))
}

/**
 * Order definitions by file then line so a listing reads like the tree.
 * @param left - first definition.
 * @param right - second definition.
 * @returns comparison result.
 */
function byLocation(left: SymbolDefinition, right: SymbolDefinition): number {
  if (left.file !== right.file) return left.file < right.file ? -1 : 1
  return left.line - right.line
}

/**
 * Flatten every definition in the index.
 * @param index - a built index.
 * @returns definitions in location order.
 */
function allDefinitions(index: SymbolIndex): SymbolDefinition[] {
  const rows: SymbolDefinition[] = []
  for (const list of index.functions.values()) rows.push(...list)
  for (const list of index.labels.values()) rows.push(...list)
  for (const list of index.macros.values()) rows.push(...list)
  rows.sort(byLocation)
  return rows
}

/**
 * Render a report as the text the model reads.
 * @param report - the action's value.
 * @returns formatted text.
 */
function formatSymbols(report: SymbolsReport): string {
  const lines: string[] = []
  const head = `${report.root} — symbol index @ ${report.builtAt}`

  if (report.action === 'stats') {
    lines.push(head)
    lines.push(
      `${report.fileCount} files (${report.reReadFiles} re-read, ${report.fileCount - report.reReadFiles} cached)`
      + ` · ${report.codeLines} code lines · ${report.scanMs} ms`,
    )
    lines.push(
      `definitions: ${report.functionCount} functions · ${report.labelCount} labels · ${report.macroCount} macros`,
    )
    lines.push(
      `references: ${report.referenceCount} static · ${report.formedCalls} formed (CALLFORM-family, not resolvable)`,
    )
    lines.push(`unresolved statement references: ${report.unresolvedCount}`)
    if (report.pluginDlls > 0) {
      lines.push(`plugins: ${report.pluginDlls} DLL(s) in ${report.pluginDir}/ · ${report.pluginMethodCount} CALLSHARP method name(s) indexed`)
    }
    for (const note of report.notes) lines.push(`note: ${note}`)
    return lines.join('\n')
  }

  if (report.action === 'lint') {
    lines.push(head)
    lines.push(`load-warning diagnostics (mirrors the engine's 警告Lv pass; all advisory):`)
    lines.push('', `duplicate non-event functions: ${report.duplicates.length}`)
    for (const row of report.duplicates) {
      lines.push(`  ${row.key} ×${row.count} — ${row.sites}`)
    }
    if (report.duplicates.length === 0) lines.push('  (none)')
    lines.push('', `builtin overrides: ${report.builtinOverrides.length}`)
    for (const row of report.builtinOverrides) {
      lines.push(`  ${row.key} — ${row.detail} — ${row.file}:${row.line}`)
    }
    if (report.builtinOverrides.length === 0) lines.push('  (none)')
    lines.push('', `never-called candidates: ${report.neverCalled.length}`)
    for (const row of report.neverCalled) {
      lines.push(`  ${row.key} — ${row.file}:${row.line}`)
    }
    if (report.neverCalled.length === 0) lines.push('  (none)')
    for (const note of report.notes) lines.push('', `note: ${note}`)
    return lines.join('\n')
  }

  if (report.action === 'unresolved') {
    lines.push(head)
    lines.push(`unresolved statement references: ${report.unresolvedCount} total, showing ${report.unresolved.length}`)
    for (const row of report.unresolved) lines.push(`  ${row.file}:${row.line}  ${row.via}  ${row.name}`)
    if (report.unresolved.length === 0) lines.push('  (none)')
    for (const note of report.notes) lines.push(`note: ${note}`)
    return lines.join('\n')
  }

  if (report.action === 'list') {
    lines.push(head)
    lines.push(
      `definitions: ${report.definitionTotal} match, showing ${report.definitions.length}`
      + (report.definitions.length > 0 ? ` from offset ${report.offset}` : ''),
    )
    for (const definition of report.definitions) {
      const params = definition.params.length > 0 ? `(${definition.params.join(', ')})` : ''
      const owner = definition.owner === '' ? '' : ` in @${definition.owner}`
      lines.push(`  ${definition.file}:${definition.line}  ${definition.kind}  ${definition.name}${params}${owner}`)
    }
    if (report.definitions.length === 0) lines.push('  (none)')
    for (const note of report.notes) lines.push(`note: ${note}`)
    return lines.join('\n')
  }

  // find / refs
  lines.push(head)
  const kindText = report.byKind.length === 0
    ? 'no references'
    : report.byKind.map(row => `${row.file} ${row.count}`).join(', ')

  lines.push(`${report.key} — ${report.definitionTotal} definition(s), ${report.referenceTotal} reference(s) (${kindText})`)
  if (report.missing) {
    lines.push(
      `WARNING: ${report.key} is called but nothing in this project defines it.`
      + ' Either the name is misspelled, or it lives in a file the index did not scan.',
    )
  }
  for (const definition of report.definitions) {
    const params = definition.params.length > 0 ? `(${definition.params.join(', ')})` : ''
    const owner = definition.owner === '' ? '' : ` in @${definition.owner}`
    lines.push(`  ${definition.kind}  ${definition.file}:${definition.line}  ${definition.name}${params}${owner}`)
  }
  if (report.definitionTotal > report.definitions.length) {
    lines.push(`  … ${report.definitionTotal - report.definitions.length} more definitions not shown`)
  }

  if (report.byFile.length > 0) {
    lines.push('', `references by file (${report.byFile.length} shown):`)
    for (const row of report.byFile) lines.push(`  ${row.file} — ${row.count}`)
  }

  if (report.action === 'refs' && report.references.length > 0) {
    lines.push('', `reference sites (${report.references.length} of ${report.referenceTotal}):`)
    for (const reference of report.references) {
      lines.push(`  ${reference.file}:${reference.line}  ${reference.via === '' ? 'expression' : reference.via}`)
    }
    if (report.referenceTotal > report.references.length) {
      lines.push(`  … ${report.referenceTotal - report.references.length} more not shown; raise limit or use find for per-file counts`)
    }
  }

  for (const note of report.notes) lines.push(`note: ${note}`)
  return lines.join('\n')
}

/**
 * Register the symbol tool on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerSymbolTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_symbols',
    description:
      'Query a project-wide ERB symbol index: where a function/label/macro is defined, who calls it, '
      + 'and which CALL/JUMP/GOTO/CALLSHARP targets have no definition (CALLSHARP is resolved against '
      + 'plugin DLLs under Plugins/ or plugins/). Read this before renaming a function or '
      + 'before writing a helper that may already exist. The lint action reports load-warning '
      + 'diagnostics: duplicate non-event functions, functions that shadow built-in expression functions '
      + '(the engine warns or errors at load), and never-called candidates (CALLFORM files, event functions '
      + 'and engine-dispatched names excluded). '
      + 'Indexes .erb and .erh under ERB/ (or under the '
      + 'given root). The first call reads the whole tree; later calls re-read only changed files.',
    parameters: {
      action: {
        type: 'string',
        enum: ['stats', 'find', 'refs', 'list', 'unresolved', 'lint'],
        required: true,
        description: 'stats = index summary; find = definitions + per-file reference counts; '
          + 'refs = reference sites; list = browse definitions; unresolved = dead CALL/JUMP/GOTO/CALLSHARP targets; '
          + 'lint = load-warning diagnostics (duplicate non-event functions, builtin overrides, never-called candidates)',
      },
      name: { type: 'string', description: 'Symbol name for find/refs; case is ignored' },
      root: { type: 'string', description: 'Absolute project root; defaults to config.gameRoot, then the session workspace' },
      kind: { type: 'string', enum: [...KINDS], description: 'Filter for list' },
      namePrefix: { type: 'string', description: 'Only definitions whose name starts with this (list)' },
      pathPrefix: { type: 'string', description: 'Only definitions whose relative path starts with this (list)' },
      limit: { type: 'number', description: `Rows to return; default 50 (list) / 100 (refs) / 50 (unresolved), max ${MAX_ROWS}` },
      offset: { type: 'number', description: 'Rows to skip (list)' },
      refresh: { type: 'boolean', description: 'Ignore the per-file cache and re-read every file' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string' },
          root: { type: 'string' },
          builtAt: { type: 'string' },
          fileCount: { type: 'number' },
          reReadFiles: { type: 'number' },
          codeLines: { type: 'number' },
          scanMs: { type: 'number' },
          functionCount: { type: 'number' },
          labelCount: { type: 'number' },
          macroCount: { type: 'number' },
          referenceCount: { type: 'number' },
          formedCalls: { type: 'number' },
          unresolvedCount: { type: 'number' },
          pluginDlls: { type: 'number' },
          pluginMethodCount: { type: 'number' },
          pluginDir: { type: 'string' },
          key: { type: 'string' },
          missing: { type: 'boolean' },
          definitions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                key: { type: 'string' },
                kind: { type: 'string' },
                file: { type: 'string' },
                path: { type: 'string' },
                line: { type: 'number' },
                params: { type: 'array', items: { type: 'string' } },
                owner: { type: 'string' },
              },
            },
          },
          definitionTotal: { type: 'number' },
          offset: { type: 'number' },
          references: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                kind: { type: 'string' },
                via: { type: 'string' },
                file: { type: 'string' },
                line: { type: 'number' },
              },
            },
          },
          referenceTotal: { type: 'number' },
          byKind: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { file: { type: 'string' }, count: { type: 'number' } },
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
          unresolved: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                via: { type: 'string' },
                file: { type: 'string' },
                line: { type: 'number' },
              },
            },
          },
          duplicates: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                key: { type: 'string' },
                count: { type: 'number' },
                sites: { type: 'string' },
              },
            },
          },
          builtinOverrides: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                key: { type: 'string' },
                detail: { type: 'string' },
                file: { type: 'string' },
                line: { type: 'number' },
              },
            },
          },
          neverCalled: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                key: { type: 'string' },
                file: { type: 'string' },
                line: { type: 'number' },
              },
            },
          },
          notes: { type: 'array', items: { type: 'string' } },
        },
      },
      render: (_args, value) => [{ type: 'text', text: formatSymbols(value as unknown as SymbolsReport) }],
    },
    async execute(args, exec) {
      const action = args.action
      if (action === undefined) throw new ToolArgsError(['action: required'])

      const requestedRoot = args.root?.trim() ?? ''
      const root = requestedRoot !== ''
        ? requestedRoot
        : (config.gameRoot.trim() !== '' ? config.gameRoot.trim() : sessionWorkspace(exec))
      if (root === undefined || root === '') {
        throw new ToolArgsError([
          'root: pass a project path, or set config.gameRoot, or open the game folder as the workspace',
        ])
      }
      if (!isAbsolute(root)) throw new ToolArgsError(['root: must be an absolute path'])

      const limit = args.limit ?? (action === 'refs' ? DEFAULT_REF_LIMIT : action === 'list' ? DEFAULT_LIST_LIMIT : DEFAULT_UNRESOLVED_LIMIT)
      if (!Number.isFinite(limit) || limit < 1 || limit > MAX_ROWS) {
        throw new ToolArgsError([`limit: must be between 1 and ${MAX_ROWS}`])
      }
      const offset = args.offset ?? 0
      if (!Number.isFinite(offset) || offset < 0) throw new ToolArgsError(['offset: must be 0 or greater'])

      if ((action === 'find' || action === 'refs') && (args.name ?? '').trim() === '') {
        throw new ToolArgsError([`name: required for action "${action}"`])
      }

      const index = await buildSymbolIndex(root, {
        ...(exec.signal ? { signal: exec.signal } : {}),
        ...(args.refresh === true ? { refresh: true } : {}),
      })
      const counts = countReferences(index)

      const base: SymbolsReport = {
        action,
        root: index.root,
        builtAt: index.builtAt,
        fileCount: index.fileCount,
        reReadFiles: index.reReadFiles,
        codeLines: index.codeLines,
        scanMs: index.scanMs,
        functionCount: index.functions.size,
        labelCount: index.labels.size,
        macroCount: index.macros.size,
        referenceCount: counts.total,
        formedCalls: index.formedCalls,
        unresolvedCount: counts.unresolved,
        pluginDlls: index.pluginDlls,
        pluginMethodCount: index.pluginMethods.size,
        pluginDir: index.pluginDir,
        key: '',
        missing: false,
        definitions: [],
        definitionTotal: 0,
        offset: 0,
        references: [],
        referenceTotal: 0,
        byKind: [],
        byFile: [],
        unresolved: [],
        duplicates: [],
        builtinOverrides: [],
        neverCalled: [],
        notes: [],
      }
      if (index.truncated) base.notes.push('the file walk hit its ceiling; the index covers only part of the tree')
      if (index.skippedFiles > 0) base.notes.push(`${index.skippedFiles} file(s) skipped as unreadable or oversized`)

      if (action === 'stats') {
        // Counts must be exact even past the row cap, so stats runs the scan
        // unbounded and reports the numbers as a note; the rows themselves
        // stay empty to keep the payload small.
        const diagnostics = symbolDiagnostics(index, Number.MAX_SAFE_INTEGER)
        base.notes.push(
          `lint: ${diagnostics.duplicates.length} duplicate non-event function(s) `
          + `· ${diagnostics.builtinOverrides.length} builtin override(s) `
          + `· ${diagnostics.neverCalled.length} never-called candidate(s) — action=lint for rows`,
        )
        return base
      }

      if (action === 'lint') {
        const diagnostics = symbolDiagnostics(index, Math.floor(limit))
        base.duplicates = diagnostics.duplicates
        base.builtinOverrides = diagnostics.builtinOverrides
        base.neverCalled = diagnostics.neverCalled
        if (diagnostics.truncated) base.notes.push('a lint list was cut to the row limit; raise limit for the rest')
        if (base.neverCalled.length > 0) base.notes.push(NEVER_CALLED_NOTE)
        else base.notes.push('no never-called candidate outside the conservative exclusions')
        return base
      }

      if (action === 'unresolved') {
        const rows = unresolvedReferences(index, Math.floor(limit))
        base.unresolved = rows
        base.unresolvedCount = counts.unresolved
        if (counts.unresolved === 0) base.notes.push('no dead CALL/JUMP/GOTO/CALLSHARP target found')
        else if (counts.unresolved > rows.length) base.notes.push(`${counts.unresolved - rows.length} more not shown; raise limit`)
        return base
      }

      if (action === 'list') {
        const kind = args.kind
        if (kind !== undefined && !(KINDS as readonly string[]).includes(kind)) {
          throw new ToolArgsError([`kind: must be one of ${KINDS.join(', ')}`])
        }
        const namePrefix = (args.namePrefix ?? '').toUpperCase()
        const pathPrefix = (args.pathPrefix ?? '').replace(/\\/g, '/').toUpperCase()
        const rows = allDefinitions(index).filter(definition =>
          (kind === undefined || definition.kind === kind)
          && (namePrefix === '' || definition.key.startsWith(namePrefix))
          && (pathPrefix === '' || definition.file.toUpperCase().startsWith(pathPrefix)))
        const start = Math.floor(offset)
        base.definitionTotal = rows.length
        base.offset = start
        base.definitions = rows.slice(start, start + Math.floor(limit))
        if (rows.length > start + base.definitions.length) {
          base.notes.push(`${rows.length - start - base.definitions.length} more not shown; raise limit or offset`)
        }
        return base
      }

      const result = lookup(index, args.name ?? '')
      base.key = result.key
      base.missing = result.unresolved
      base.definitionTotal = result.functions.length + result.labels.length + result.macros.length
      base.definitions = [...result.functions, ...result.labels, ...result.macros].sort(byLocation)
      base.referenceTotal = result.references.length
      base.byKind = referencesByKind(result.references)
      base.byFile = referencesByFile(result.references, MAX_BY_FILE)

      if (result.unresolved) {
        base.notes.push(
          'expression-only hits are not reported as missing: a built-in function has no ERB definition either;'
          + ' CALLSHARP hits are checked against plugin DLL method names',
        )
      }
      if (result.functions.length + result.labels.length === 0 && result.references.length > 0) {
        const builtin = findBuiltin(result.key)
        if (index.pluginMethods.has(result.key)) {
          base.notes.push(`no user definition: a plugin DLL in ${index.pluginDir}/ provides this CALLSHARP method`)
        } else if (builtin !== undefined) {
          base.notes.push(`no user definition: engine built-in (${describeBuiltin(builtin)}), not an ERB function`)
        } else {
          base.notes.push('no user definition: every reference is an expression call, so the target is probably an engine built-in')
        }
      }
      if (result.references.length === 0 && base.definitionTotal === 0) {
        base.notes.push('nothing in the index mentions this name')
      }
      if (result.references.length === 0 && base.definitionTotal > 0) {
        base.notes.push(
          'no static reference: event functions are called by the engine, and CALLFORM/CALLSTR targets'
          + ' cannot be resolved statically — neither means dead code',
        )
      }
      const eventOnly = result.functions.length > 1
        && result.functions.every(definition => definition.key.startsWith('EVENT'))
      if (eventOnly) {
        base.notes.push('multiple definitions are legal here: the engine allows an event function to be defined many times')
      }

      if (action === 'refs') {
        const rows = result.references.slice(0, Math.floor(limit))
        base.references = rows.map(reference => ({
          kind: reference.kind,
          via: reference.via,
          file: reference.file,
          line: reference.line,
        }))
      }
      return base
    },
  }))
}
