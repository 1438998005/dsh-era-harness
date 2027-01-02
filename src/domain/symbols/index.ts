/**
 * Build and query a project-wide ERB symbol index.
 *
 * A full cold build reads 4,396 files / 172 MB in roughly five seconds. That is
 * far too slow to repeat on every tool call, so each file's symbols are cached
 * against its `mtime` + `size` and only changed files are re-read. A warm build
 * is one `stat` per file (about 0.2 s), which makes "ask again after the edit"
 * cheap enough to be the normal workflow.
 *
 * The cache holds one project at a time: switching roots drops it, so a
 * different project can never answer with the previous project's symbols.
 *
 * @module dsh-era-harness/domain/symbols/index
 */

import { readdir, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { readTextFile } from '../read-erb.ts'
import { extractFileSymbols } from './extract.ts'
import { scanPlugins } from './plugins.ts'
import type { FileSymbols, SymbolDefinition, SymbolIndex, SymbolLookup, SymbolReference } from './types.ts'

/** Byte cap for one file during indexing; larger files are skipped, not truncated. */
const MAX_FILE_BYTES = 32 * 1024 * 1024

/** Default ceiling on files per build. */
const DEFAULT_MAX_FILES = 20000

/** One cached file. */
interface CacheEntry {
  mtimeMs: number
  size: number
  symbols: FileSymbols
}

/** Process-wide cache, valid for one root at a time. */
const FILE_CACHE = new Map<string, CacheEntry>()
let cachedRoot = ''

/** Options for {@link buildSymbolIndex}. */
export interface BuildOptions {
  /** Caller cancellation. */
  signal?: AbortSignal
  /** Ceiling on files walked; default 20000. */
  maxFiles?: number
  /** Ignore the cache and re-read every file. */
  refresh?: boolean
}

/** One statement reference whose target has no definition. */
export interface UnresolvedReference {
  /** What was called or jumped to. */
  name: string
  /** `CALL` / `JUMP` / `GOTO` / … */
  via: string
  file: string
  line: number
}

/**
 * Walk a directory for ERB and ERH files.
 * @param dir - absolute directory.
 * @param out - accumulator.
 * @param limit - stop after this many files.
 * @param signal - caller cancellation.
 * @returns the files found, in walk order.
 */
async function walkSources(dir: string, out: string[], limit: number, signal?: AbortSignal): Promise<void> {
  if (out.length >= limit) return
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= limit) return
    if (signal?.aborted) return
    // A symlink could point outside the project; the index never follows one.
    if (entry.isSymbolicLink()) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      await walkSources(full, out, limit, signal)
    } else if (entry.isFile() && /\.(erb|erh)$/i.test(entry.name)) {
      out.push(full)
    }
  }
}

/**
 * Pick the directory the engine would load scripts from.
 *
 * An eraTW tree keeps `ERB/` under the project root; a bare directory of
 * scripts is also accepted so the index works on fixtures and mod folders.
 *
 * @param root - absolute project root.
 * @returns the directory to walk.
 */
async function sourceRoot(root: string): Promise<string> {
  const erb = join(root, 'ERB')
  try {
    if ((await stat(erb)).isDirectory()) return erb
  } catch {
    /* not an eraTW layout: walk the root itself */
  }
  return root
}

/**
 * Build (or refresh) the index for one project.
 *
 * @param root - absolute project root, or the directory holding the scripts.
 * @param options - cancellation, ceiling and cache control.
 * @returns the aggregated index.
 */
export async function buildSymbolIndex(root: string, options: BuildOptions = {}): Promise<SymbolIndex> {
  const rootAbs = resolve(root)
  if (cachedRoot !== rootAbs || options.refresh === true) {
    FILE_CACHE.clear()
    cachedRoot = rootAbs
  }

  const started = Date.now()
  const limit = options.maxFiles ?? DEFAULT_MAX_FILES
  const files: string[] = []
  const scanRoot = await sourceRoot(rootAbs)
  await walkSources(scanRoot, files, limit, options.signal)
  const truncated = files.length >= limit

  const functions = new Map<string, SymbolDefinition[]>()
  const labels = new Map<string, SymbolDefinition[]>()
  const labelsByName = new Map<string, SymbolDefinition[]>()
  const macros = new Map<string, SymbolDefinition[]>()
  const functionRefs = new Map<string, SymbolReference[]>()
  const labelRefs = new Map<string, SymbolReference[]>()
  const formedCallFiles = new Set<string>()
  let codeLines = 0
  let formedCalls = 0
  let issues = 0
  let reReadFiles = 0
  let skippedFiles = 0

  const push = <T>(map: Map<string, T[]>, key: string, value: T): void => {
    const list = map.get(key)
    if (list === undefined) map.set(key, [value])
    else list.push(value)
  }

  for (const file of files) {
    if (options.signal?.aborted) break
    let info
    try {
      info = await stat(file)
    } catch {
      continue
    }

    const cached = FILE_CACHE.get(file)
    let symbols: FileSymbols
    const relPath = relative(rootAbs, file).split(sep).join('/')
    if (options.refresh !== true && cached !== undefined && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
      symbols = cached.symbols
    } else {
      let read
      try {
        read = await readTextFile(file, {
          maxBytes: MAX_FILE_BYTES,
          ...(options.signal ? { signal: options.signal } : {}),
        })
      } catch {
        skippedFiles += 1
        continue
      }
      // A truncated read would index half a file and then cache that half.
      if (read.truncated) {
        skippedFiles += 1
        continue
      }
      symbols = extractFileSymbols(read.text, {
        path: file,
        relative: relPath,
      })
      FILE_CACHE.set(file, { mtimeMs: info.mtimeMs, size: info.size, symbols })
      reReadFiles += 1
    }

    codeLines += symbols.codeLines
    formedCalls += symbols.formedCalls
    issues += symbols.issues
    if (symbols.formedCalls > 0) formedCallFiles.add(relPath)
    for (const definition of symbols.functions) push(functions, definition.key, definition)
    for (const definition of symbols.macros) push(macros, definition.key, definition)
    for (const definition of symbols.labels) {
      const scope = definition.owner.toUpperCase()
      push(labels, `${scope}\u0000${definition.key}`, definition)
      push(labelsByName, definition.key, definition)
    }
    for (const reference of symbols.references) {
      if (reference.kind === 'goto') push(labelRefs, `${reference.scope}\u0000${reference.target}`, reference)
      else push(functionRefs, reference.target, reference)
    }
  }

  const pluginScan = await scanPlugins(rootAbs)

  return {
    root: rootAbs,
    builtAt: new Date().toISOString(),
    fileCount: files.length,
    reReadFiles,
    skippedFiles,
    truncated,
    codeLines,
    scanMs: Date.now() - started,
    functions,
    labels,
    labelsByName,
    macros,
    functionRefs,
    labelRefs,
    formedCalls,
    formedCallFiles,
    issues,
    pluginDir: pluginScan.dir,
    pluginDlls: pluginScan.dllCount,
    pluginMethods: pluginScan.methods,
  }
}

/**
 * Drop the cached file symbols.
 *
 * Called by tests so one case cannot inherit another case's fixtures.
 */
export function clearSymbolCache(): void {
  FILE_CACHE.clear()
  cachedRoot = ''
}

/**
 * Resolve one name against the index.
 *
 * @param index - a built index.
 * @param name - any spelling of the name; case is folded.
 * @returns definitions of every kind plus all references to them.
 */
export function lookup(index: SymbolIndex, name: string): SymbolLookup {
  const key = name.trim().toUpperCase()
  const functions = index.functions.get(key) ?? []
  const labels = index.labelsByName.get(key) ?? []
  const macros = index.macros.get(key) ?? []

  const references: SymbolReference[] = [...(index.functionRefs.get(key) ?? [])]
  for (const label of labels) {
    references.push(...(index.labelRefs.get(`${label.owner.toUpperCase()}\u0000${key}`) ?? []))
  }
  references.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))

  // A built-in expression function has no ERB definition either, so only a
  // statement reference proves the symbol is genuinely missing. `CALLSHARP`
  // targets are provided by plugin DLLs, not by @functions.
  const pluginResolved = index.pluginMethods?.has(key) ?? false
  const unresolved = functions.length === 0 && labels.length === 0
    && references.some(reference => reference.kind !== 'expression'
      && !(reference.kind === 'sharp' && pluginResolved))

  return { name, key, functions, labels, macros, references, unresolved }
}

/**
 * List every statement reference whose target is not defined anywhere.
 *
 * Expression-only names are excluded: `ABS(`, `GROUPMATCH(` and friends are
 * engine built-ins with no ERB definition, and reporting them would bury the
 * handful of real dead calls under thousands of false positives. `CALLSHARP`
 * names covered by a method candidate from `Plugins/*.dll` are excluded too.
 *
 * @param index - a built index.
 * @param limit - how many rows to return.
 * @returns unresolved references, ordered by file then line.
 */
export function unresolvedReferences(index: SymbolIndex, limit: number): UnresolvedReference[] {
  const rows: UnresolvedReference[] = []
  for (const [key, references] of index.functionRefs) {
    if (index.functions.has(key)) continue
    const pluginResolved = index.pluginMethods?.has(key) ?? false
    for (const reference of references) {
      if (reference.kind === 'expression') continue
      if (reference.kind === 'sharp' && pluginResolved) continue
      rows.push({ name: key, via: reference.via, file: reference.file, line: reference.line })
    }
  }
  for (const [key, references] of index.labelRefs) {
    if (index.labels.has(key)) continue
    const label = key.split('\u0000')[1] ?? key
    for (const reference of references) {
      rows.push({ name: label, via: reference.via, file: reference.file, line: reference.line })
    }
  }
  rows.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
  return rows.slice(0, limit)
}

/**
 * Group references by file, largest first, for a rename-impact summary.
 * @param references - references to one symbol.
 * @param limit - how many files to return.
 * @returns per-file counts.
 */
export function referencesByFile(
  references: readonly SymbolReference[],
  limit: number,
): Array<{ file: string; count: number }> {
  const counts = new Map<string, number>()
  for (const reference of references) counts.set(reference.file, (counts.get(reference.file) ?? 0) + 1)
  return [...counts.entries()]
    .map(([file, count]) => ({ file, count }))
    .sort((a, b) => b.count - a.count || (a.file < b.file ? -1 : 1))
    .slice(0, limit)
}
