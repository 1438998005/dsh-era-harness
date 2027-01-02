/**
 * Shapes for the project-wide ERB symbol index.
 *
 * The index answers three questions the model cannot answer by reading one
 * file: where is this function defined, who calls it, and which calls point at
 * nothing. Everything is keyed by a case-folded name because Emuera ignores
 * case in function names unless `DO NOT IGNORE CASE FOR FUNCTIONS AND
 * ATTRIBUTES` is turned on.
 *
 * @module dsh-era-harness/domain/symbols/types
 */

/** What a definition declares. */
export type SymbolKind =
  /** `@NAME` — a command function called with `CALL` / `JUMP`. */
  | 'function'
  /** `@NAME` followed by `#FUNCTION` — usable inside an expression. */
  | 'expression-function'
  /** `@NAME` followed by `#FUNCTIONS` — string-returning expression function. */
  | 'expression-string-function'
  /** `$NAME` — a jump target, scoped to the function that contains it. */
  | 'label'
  /** `#DEFINE NAME` — a preprocessor macro. */
  | 'macro'

/** One definition site. */
export interface SymbolDefinition {
  /** Name exactly as written in the source (case preserved). */
  name: string
  /** Case-folded lookup key. */
  key: string
  kind: SymbolKind
  /** Absolute path of the defining file. */
  path: string
  /** Path relative to the project root, forward slashes, for display. */
  file: string
  /** 1-based line of the definition. */
  line: number
  /** Declared parameters in order; empty when the label has no parameter list. */
  params: string[]
  /**
   * Owning function name for a `$label`; empty for everything else. Labels are
   * function-scoped, so the owner is part of the identity, not decoration.
   */
  owner: string
}

/** How a reference reaches its target. */
export type ReferenceKind =
  /** `CALL` / `TRYCALL` / `CALLF` / `TRYCALLF` / `CALLEVENT` / `TRYCCALL`. */
  | 'call'
  /** `JUMP` / `TRYJUMP` / `TRYCCJUMP` — replaces the frame instead of pushing. */
  | 'jump'
  /** `CALLSHARP` — dispatches to a C# plugin method from `Plugins/*.dll`, not an ERB function. */
  | 'sharp'
  /** `GOTO` / `TRYGOTO` — targets a `$label` inside the current function. */
  | 'goto'
  /** `NAME(...)` in expression position — only `#FUNCTION`/`#FUNCTIONS` targets. */
  | 'expression'

/** One reference site. */
export interface SymbolReference {
  kind: ReferenceKind
  /** Case-folded name this reference points at. */
  target: string
  /**
   * Owning function for a `goto` reference, case-folded; empty for everything
   * else. Labels are function-scoped, so `GOTO DONE` in two functions is two
   * different references.
   */
  scope: string
  /** Absolute path of the referencing file. */
  path: string
  /** Path relative to the project root, forward slashes, for display. */
  file: string
  /** 1-based line of the reference. */
  line: number
  /**
   * The statement keyword that carried the reference (`CALL`, `GOTO`, …), or
   * empty for an expression call.
   */
  via: string
}

/** Everything one file contributes. Cached between builds. */
export interface FileSymbols {
  functions: SymbolDefinition[]
  labels: SymbolDefinition[]
  macros: SymbolDefinition[]
  references: SymbolReference[]
  /** Code lines the extractor walked; used for the scan-rate note. */
  codeLines: number
  /** `CALLFORM`-family references, which cannot be resolved statically. */
  formedCalls: number
  /** `{}` continuation problems found while reading the file. */
  issues: number
}

/** A built index for one project root. */
export interface SymbolIndex {
  root: string
  /** ISO timestamp of the build. */
  builtAt: string
  /** ERB + ERH files considered. */
  fileCount: number
  /** Files re-read on this build; the rest came from the cache. */
  reReadFiles: number
  /** Files skipped because they were unreadable or larger than the byte cap. */
  skippedFiles: number
  /** True when the walk hit `maxFiles` and the index covers only part of the tree. */
  truncated: boolean
  codeLines: number
  /** Wall time of the whole build, including the stat pass. */
  scanMs: number
  /** Function definitions keyed by case-folded name. */
  functions: Map<string, SymbolDefinition[]>
  /** Label definitions keyed by `OWNER\u0000LABEL`. */
  labels: Map<string, SymbolDefinition[]>
  /** The same label definitions keyed by label name only, for name lookups. */
  labelsByName: Map<string, SymbolDefinition[]>
  /** `#DEFINE` macros keyed by case-folded name. */
  macros: Map<string, SymbolDefinition[]>
  /** Statement and expression references to functions, keyed by name. */
  functionRefs: Map<string, SymbolReference[]>
  /** `GOTO` references keyed by `OWNER\u0000LABEL`. */
  labelRefs: Map<string, SymbolReference[]>
  /** References whose target was a formed string and cannot be resolved. */
  formedCalls: number
  /** Relative paths (forward slashes) of files that contain at least one CALLFORM-family statement. */
  formedCallFiles: Set<string>
  /** `{}` continuation problems across the tree; the edit tool reports them per file. */
  issues: number
  /** Plugin directory name under the root (`Plugins` / `plugins`); empty when absent. */
  pluginDir: string
  /** Plugin DLLs carrying the `PluginManifest` metadata token. */
  pluginDlls: number
  /** Candidate plugin method names (ASCII uppercase) that `CALLSHARP` may target. */
  pluginMethods: Set<string>
}

/** Result of resolving one name against the index. */
export interface SymbolLookup {
  /** The name as the caller wrote it. */
  name: string
  /** Case-folded key actually used. */
  key: string
  functions: SymbolDefinition[]
  labels: SymbolDefinition[]
  macros: SymbolDefinition[]
  /** All references to any of the definitions above. */
  references: SymbolReference[]
  /**
   * True when a statement-level `CALL`/`JUMP`/`GOTO`/`CALLSHARP` names this
   * symbol but nothing defines it (`CALLSHARP` is resolved against plugin DLL
   * method names). Expression-only hits are not enough: a built-in function has
   * no ERB definition either.
   */
  unresolved: boolean
}
