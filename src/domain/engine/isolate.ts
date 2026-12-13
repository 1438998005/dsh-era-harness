/**
 * Isolated copies for `era_selftest`.
 *
 * `smoke` and `fuzz` send real input to the engine, which can advance the story
 * and write saves. Running them against the user's real project is therefore
 * not acceptable as a default. This module copies the parts of a game tree that
 * the engine needs into a temporary directory, keeps the real tree read-only,
 * and cleans the copy up afterwards.
 *
 * The copy is deliberately conservative: unknown files are copied, while
 * backups, VCS data, logs, saves (opt-in), and the lazy-loading index are
 * skipped. The engine can rebuild the index; copying it would only preserve a
 * stale one.
 *
 * @module dsh-era-harness/domain/engine/isolate
 */

import { copyFile, cp, lstat, mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { isInsideRoot } from '../path.ts'

/** Top-level or nested directory names never copied. */
const EXCLUDED_DIRS = new Set(['_备份', '.era-harness', '.git', 'node_modules', 'logs', 'debug'])

/** Files never copied: generated logs and the rebuildable lazy index. */
const EXCLUDED_FILES = new Set([
  'analysis.log',
  'emuera.log',
  'lazyloading.bin',
  'lazyloading.dat',
  'lazyloadingfiles.bin',
])

/** Copy options. */
export interface IsolateOptions {
  /** Real project root. */
  gameRoot: string
  /** Engine executable, normally inside the project root. */
  enginePath: string
  /** Copy `sav/` too. Default false: start from a clean title screen. */
  copySaves?: boolean
  /** Parent directory for the copy. Default the OS temp directory. */
  tempParent?: string
  /**
   * Relative paths or directory prefixes to omit from the copy. Useful for
   * archive/readme trees that the engine parses but that are not active game
   * code. Paths are relative to `gameRoot`; absolute paths and `..` are rejected.
   */
  exclude?: readonly string[]
}

/** One isolated game tree. */
export interface IsolatedGame {
  /** Absolute copy root. */
  root: string
  /** Engine executable inside the copy. */
  enginePath: string
  /** Time spent copying. */
  copyDurationMs: number
}

/** Cleanup result; cleanup failures are reported, not thrown. */
export interface IsolationCleanup {
  cleaned: boolean
  error?: string
}

function normalizeSegments(relativePath: string): string[] {
  return relativePath
    .replace(/\\/g, '/')
    .split('/')
    .filter(segment => segment !== '' && segment !== '.')
}

/**
 * Validate and normalize user-supplied exclusion prefixes.
 *
 * Exclusions are relative to the game root. This deliberately refuses absolute
 * paths and `..` so a typo cannot make the copier walk outside the project.
 *
 * @param paths - raw relative paths or directory prefixes.
 * @returns normalized, de-duplicated prefixes using `/` separators.
 */
export function normalizeExcludePaths(paths: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of paths) {
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw new Error('排除项必须是非空的相对路径')
    }
    const cleaned = raw.trim()
    if (isAbsolute(cleaned)) {
      throw new Error(`排除项必须是相对路径：${cleaned}`)
    }
    const segments = normalizeSegments(cleaned)
    if (segments.length === 0 || segments.some(segment => segment === '..')) {
      throw new Error(`排除项不能为空或包含 ..：${cleaned}`)
    }
    const normalized = segments.join('/')
    const key = normalized.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
  }
  return result
}

/**
 * Decide whether one source entry is copied.
 *
 * @param relativePath - path relative to the game root (`''` for the root).
 * @param copySaves - keep `sav/` when true.
 * @param excludePaths - relative prefixes to omit (already validated preferred).
 * @returns false for generated / disposable / excluded entries.
 */
export function shouldCopyEntry(
  relativePath: string,
  copySaves = false,
  excludePaths: readonly string[] = [],
): boolean {
  const segments = normalizeSegments(relativePath)
  if (segments.length === 0) return true
  if (segments.some(segment => EXCLUDED_DIRS.has(segment.toLowerCase()))) return false
  if (!copySaves && segments.some(segment => segment.toLowerCase() === 'sav')) return false
  const base = (segments[segments.length - 1] ?? '').toLowerCase()
  if (EXCLUDED_FILES.has(base)) return false

  const lower = segments.map(segment => segment.toLowerCase())
  return !excludePaths.some(prefix => {
    const prefixSegments = normalizeSegments(prefix).map(segment => segment.toLowerCase())
    return prefixSegments.length > 0
      && prefixSegments.length <= lower.length
      && prefixSegments.every((segment, index) => segment === lower[index])
  })
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Create a temporary copy of a game tree.
 *
 * @param options - real root, engine path and copy switches.
 * @returns the copy root and the engine path inside it.
 * @throws when the source root or engine is unusable, or the copy cannot be made.
 */
export async function createIsolatedGame(options: IsolateOptions): Promise<IsolatedGame> {
  const gameRoot = resolve(options.gameRoot)
  const enginePath = resolve(options.enginePath)
  if (!isAbsolute(gameRoot) || !isAbsolute(enginePath)) {
    throw new Error('隔离副本需要绝对路径的 gameRoot 与 enginePath')
  }

  const parent = resolve(options.tempParent ?? tmpdir())
  if (isInsideRoot(gameRoot, parent)) {
    throw new Error('隔离副本不能创建在工程根内（会递归复制）')
  }
  await mkdir(parent, { recursive: true })
  const excludePaths = normalizeExcludePaths(options.exclude ?? [])

  const startedAt = Date.now()
  const root = await mkdtemp(join(parent, 'dsh-era-selftest-'))
  try {
    await cp(gameRoot, root, {
      recursive: true,
      filter: async (source) => {
        if (source !== gameRoot) {
          const info = await lstat(source)
          if (info.isSymbolicLink()) return false
        }
        const rel = relative(gameRoot, source)
        return shouldCopyEntry(rel, options.copySaves === true, excludePaths)
      },
    })

    let copiedEngine: string
    if (isInsideRoot(gameRoot, enginePath)) {
      copiedEngine = join(root, relative(gameRoot, enginePath))
    } else {
      copiedEngine = join(root, basename(enginePath))
      await copyFile(enginePath, copiedEngine)
    }
    const info = await stat(copiedEngine)
    if (!info.isFile()) throw new Error(`副本内引擎不是文件：${copiedEngine}`)

    return {
      root,
      enginePath: copiedEngine,
      copyDurationMs: Date.now() - startedAt,
    }
  } catch (error) {
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
    throw new Error(`创建隔离副本失败：${errorText(error)}`)
  }
}

/**
 * Remove an isolated copy.
 *
 * @param root - copy root returned by {@link createIsolatedGame}.
 * @returns a result instead of throwing; Windows may hold a file briefly.
 */
export async function disposeIsolatedGame(root: string): Promise<IsolationCleanup> {
  try {
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 })
    return { cleaned: true }
  } catch (error) {
    return { cleaned: false, error: errorText(error) }
  }
}

/** Platform label used in reports and tests. */
export const ISOLATION_PLATFORM = process.platform === 'win32' ? 'windows' : process.platform
