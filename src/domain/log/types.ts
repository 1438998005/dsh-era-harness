/**
 * Emuera engine log model.
 *
 * Ported from `era-harness-core/src/log/types.ts` (Apache-2.0, same author).
 * One deliberate change: the gameplay body is **not** kept. Runtime logs carry
 * real dialogue and status dumps, which must not enter a model context or a
 * fixture; only the count survives.
 *
 * @module dsh-era-harness/domain/log/types
 */

/** One structured engine diagnostic class. */
export type DiagnosticKind =
  | 'unresolved-identifier'
  | 'variable-not-in-function'
  | 'continue-outside-loop'
  | 'missing-next'
  | 'callf-non-function'
  | 'unparseable-line'
  | 'hash-line-not-after-declaration'
  | 'skipend-missing'
  | 'chara-array-too-many-args'
  | 'unclosed-triple-quote'
  | 'arg-type-mismatch'
  | 'unmatched-percent'
  | 'text-after-command'
  | 'percent-expr-not-string'
  | 'case-outside-selectcase'
  | 'fatal-unexpected-error'
  | 'other'

/** Engine warning level from `警告LvN`; lower is more severe, 0 is usually informational. */
export type Severity = 0 | 1 | 2 | 3 | 4

/** One `警告LvN:file:第M行:message` entry plus its source snippet. */
export interface Diagnostic {
  kind: DiagnosticKind
  severity: Severity
  /** Path exactly as the engine printed it (usually relative, backslash-separated). */
  file: string
  /** 1-based line number; the engine may report line 0. */
  line: number
  /** Engine message text without the location prefix. */
  message: string
  /** Identifier / variable / array name extracted from the message. */
  identifier?: string
  /** Function name extracted from the message, `@` prefix kept. */
  functionName?: string
  /** 1-based argument index extracted from the message. */
  argIndex?: number
  /** Source lines printed after the diagnostic, verbatim. */
  sourceLines: string[]
  /** Original diagnostic line. */
  raw: string
}

/** The `发生了预期以外的错误` block. */
export interface FatalError {
  /** Engine version string printed in the fatal line. */
  engine: string
  /** Exception class, e.g. `MinorShift.Emuera.Runtime.Utils.CodeEE`. */
  exceptionClass: string
  /** Exception message. */
  exceptionMessage: string
  /** Remaining explanation lines (stop notice, compatibility hint). */
  detailLines: string[]
}

/** Load-time statistics the engine prints into the header area. */
export interface SessionInfo {
  lazyIndexCount?: number
  lazyIndexRegenerated?: boolean
  lazyIndexUpdated?: boolean
  modifiedFileCount?: number
  unmodifiedFileCount?: number
  loadSeconds?: number
  dictLoadMs?: number
}

/** Parsed `Emuera.NET SkiaSharp …` header line. */
export interface EngineInfo {
  flavor: 'skia' | 'unknown'
  raw: string
  /** Engine baseline, e.g. `1824`. */
  base?: string
  /** Runtime version, e.g. `v24`. */
  runtime?: string
  /** EM extension version, e.g. `v18`. */
  em?: string
  /** EE extension version, e.g. `v56`. */
  ee?: string
  /** Skia version, e.g. `v16`. */
  skia?: string
}

/** Game build line from `# 变体`. */
export interface VariantInfo {
  name: string
  version: string
}

/** One parsed log file. */
export interface LogSession {
  engine: EngineInfo | null
  variant: VariantInfo | null
  diagnostics: Diagnostic[]
  fatalError: FatalError | null
  session: SessionInfo
  /** Fixed engine notices (`如果出现了错误…`, plugin hints). */
  headerNotes: string[]
  /** How many non-diagnostic body lines were skipped (gameplay output). */
  outputLineCount: number
}
