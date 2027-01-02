/**
 * Project-wide symbol diagnostics: load-time problems the per-file extractors
 * cannot see because they need the whole tree.
 *
 * Ported from emuera-tty's loadcheck pass (知识库/22 §22.3 A2/A4, A3):
 *
 * - **Duplicate non-event functions.** Defining the same function name twice
 *   is a load warning; the engine keeps only one definition, and which one
 *   wins depends on file load order (ICU vs NLS vs NTFS collation differs
 *   between machines). Event functions (`EVENT…`) are legal to repeat and are
 *   excluded.
 * - **Builtin overrides.** A `@function` whose name is also a built-in
 *   *expression function* shadows it: the engine warns at load, and rejects
 *   the file outright unless `システム関数の上書きを許可する` is enabled
 *   (Emuera's `CheckUserLabelName`, mirrored by emuera-tty parser.rs).
 *   Statement names are deliberately not checked — defining `@CALL` or
 *   `@ADDCHARA` is legal because statements and function names live in
 *   different namespaces.
 * - **Never-called candidates.** Functions with zero static references that
 *   are also not engine-called (see {@link isSystemCalledName}) and not
 *   expression functions. Any function defined in a file that contains a
 *   `CALLFORM`-family statement is excluded — that file may reach its helpers
 *   through runtime-built names, so "no static reference" proves nothing
 *   (emuera-tty's CALLFORM short-circuit).
 *
 * Everything here is advisory: these mirror engine *load warnings*, not
 * errors, and each list is bounded by the caller's limit.
 *
 * @module dsh-era-harness/domain/symbols/diagnostics
 */

import { BUILTIN_FUNCTIONS } from '../reference/builtins.ts'
import { isSystemCalledName } from './system-calls.ts'
import type { SymbolIndex } from './types.ts'

/** One function name defined two or more times outside the EVENT family. */
export interface DuplicateFunctionRow {
  /** Name as written at the first definition site. */
  name: string
  /** Case-folded key. */
  key: string
  /** How many definitions share this name. */
  count: number
  /** Up to three `file:line` sites, for orientation. */
  sites: string
}

/** One function whose name is a built-in expression function name. */
export interface BuiltinOverrideRow {
  /** Name as written. */
  name: string
  /** Case-folded key. */
  key: string
  /** Human-readable builtin detail (return type / arity / engine gate). */
  detail: string
  /** First defining file, relative to the root. */
  file: string
  /** 1-based line of the first definition. */
  line: number
}

/** One function with no static reference, not engine-called. */
export interface NeverCalledRow {
  /** Name as written. */
  name: string
  /** Case-folded key. */
  key: string
  /** Defining file, relative to the root. */
  file: string
  /** 1-based line of the definition. */
  line: number
}

/** The full diagnostics payload for one index. */
export interface SymbolDiagnostics {
  duplicates: DuplicateFunctionRow[]
  builtinOverrides: BuiltinOverrideRow[]
  neverCalled: NeverCalledRow[]
  /** True when any list was cut to `limit` and more rows exist. */
  truncated: boolean
}

/** Cap on the `sites` string per duplicate row, so wide lists stay bounded. */
const MAX_SITES = 3

/**
 * Compute the three diagnostics lists for one index.
 *
 * @param index - a built index.
 * @param limit - maximum rows per list (default 50).
 * @returns bounded lists plus a truncation flag.
 */
export function symbolDiagnostics(index: SymbolIndex, limit = 50): SymbolDiagnostics {
  const capped = Math.max(1, Math.floor(limit))
  let truncated = false

  const duplicates: DuplicateFunctionRow[] = []
  const builtinOverrides: BuiltinOverrideRow[] = []
  const neverCalled: NeverCalledRow[] = []

  for (const [key, definitions] of index.functions) {
    if (definitions.length === 0) continue
    const first = definitions[0]!

    if (definitions.length >= 2 && !key.startsWith('EVENT')) {
      if (duplicates.length >= capped) truncated = true
      else {
        duplicates.push({
          name: first.name,
          key,
          count: definitions.length,
          sites: definitions
            .slice(0, MAX_SITES)
            .map(definition => `${definition.file}:${definition.line}`)
            .join(', '),
        })
      }
    }

    // Emuera only warns/errors for a function named like a built-in
    // *expression* function (CheckUserLabelName, gated by
    // システム関数の上書きが…; emuera-tty parser.rs 1354-1372 mirrors it).
    // Defining a @function named after a *statement* (@CALL, @ADDCHARA…) is
    // legal — statements and function names live in different namespaces —
    // so the statement table is deliberately not checked here.
    const functionRow = BUILTIN_FUNCTIONS[key]
    if (functionRow !== undefined) {
      if (builtinOverrides.length >= capped) truncated = true
      else {
        builtinOverrides.push({
          name: first.name,
          key,
          detail:
            `built-in expression function, returns ${functionRow[0]} `
            + `(${functionRow[1]}…${functionRow[2] === -1 ? 'variadic' : functionRow[2]} args); the engine warns at load `
            + 'and rejects it outright unless システム関数の上書きを許可する is enabled',
          file: first.file,
          line: first.line,
        })
      }
    }

    if (
      (index.functionRefs.get(key) ?? []).length === 0
      && !key.startsWith('EVENT')
      && !isSystemCalledName(key)
      && definitions.every(definition => definition.kind === 'function')
      && !definitions.some(definition => index.formedCallFiles.has(definition.file))
    ) {
      if (neverCalled.length >= capped) truncated = true
      else neverCalled.push({ name: first.name, key, file: first.file, line: first.line })
    }
  }

  const byKey = (a: { key: string }, b: { key: string }): number =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0
  duplicates.sort((a, b) => b.count - a.count || byKey(a, b))
  builtinOverrides.sort(byKey)
  neverCalled.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))

  return {
    duplicates: duplicates.slice(0, capped),
    builtinOverrides: builtinOverrides.slice(0, capped),
    neverCalled: neverCalled.slice(0, capped),
    truncated,
  }
}

/** The standing caveat attached to the `lint` action's notes. */
export const NEVER_CALLED_NOTE =
  'never-called is deliberately conservative: CALLFORM targets, event functions, engine-dispatched '
  + 'names (SHOW_STATUS, COM<n>, …) and #FUNCTION-style expression functions are all excluded, and any '
  + 'file containing a CALLFORM statement silences the report for every function it defines. An entry '
  + 'here is a candidate, not a verdict — search the project for dynamic dispatch before deleting.'
