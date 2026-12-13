/**
 * Compile baselines for `era_selftest`.
 *
 * A real eraTW `Analysis.log` contains thousands of pre-existing warnings. A
 * raw diagnostic list therefore cannot answer "what did this edit break?".
 * This module stores a stable fingerprint of a known run and compares later
 * runs against it.
 *
 * Identity deliberately ignores the line number: a one-line edit would
 * otherwise turn every later diagnostic into a false "new" entry. Duplicate
 * messages are compared by count, so adding/removing one copy is still visible.
 *
 * @module dsh-era-harness/domain/engine/baseline
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { LogSession } from '../log/types.ts'

/** How the caller wants the baseline handled. */
export type BaselineMode = 'auto' | 'record' | 'compare' | 'off'

/** Which new diagnostics should fail a run. */
export type FailOnNew = 'none' | 'severe' | 'any'

/** One aggregated diagnostic class in a baseline. */
export interface BaselineEntry {
  kind: string
  severity: number
  /** Normalized path; line number is only a sample, never part of identity. */
  file: string
  line: number
  message: string
  count: number
}

/** Persisted baseline file. */
export interface BaselineFile {
  version: 1
  createdAt: string
  engineFile: string
  engineVersion?: string
  gameRoot: string
  /** Emuera stopped at its Analysis.log warning cap; the tail is unknown. */
  truncated?: boolean
  entries: BaselineEntry[]
}

/** One new / removed diagnostic sample returned to the report. */
export interface BaselineDiagnostic {
  kind: string
  severity: number
  file: string
  line: number
  message: string
  count: number
}

/** Result of recording or comparing a baseline. */
export interface BaselineComparison {
  mode: 'record' | 'compare'
  path: string
  created: boolean
  /** A corrupt baseline was replaced during `auto`. */
  recreated?: boolean
  newDiagnostics: BaselineDiagnostic[]
  removedDiagnostics: BaselineDiagnostic[]
  newCount: number
  removedCount: number
  unchangedCount: number
  /** Current and/or recorded log stopped at the engine's diagnostic cap. */
  truncated?: boolean
  error?: string
}

/** Baseline context supplied by the self-test caller. */
export interface BaselineContext {
  gameRoot: string
  engineFile: string
  engineVersion?: string
  /** Root that absolute diagnostic paths should be made relative to. */
  sourceRoot?: string
  /** The diagnostic source is known to be complete (e.g. debug/console.log). */
  full?: boolean
}

/** Max samples in one report; counts stay complete. */
const MAX_SAMPLES = 50

/**
 * Emuera stops writing `警告Lv...` lines at this exact count. A log that hits
 * the cap cannot prove that no diagnostics exist beyond it.
 */
export const DIAGNOSTIC_CAP = 9999

/** Whether a parsed log hit the engine-side warning cap. */
export function isTruncatedDiagnostics(count: number): boolean {
  return count >= DIAGNOSTIC_CAP
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function normalizeFile(file: string, gameRoot: string): string {
  const normalized = file.replace(/\\/g, '/')
  if (normalized === '') return '<unknown>'
  if (isAbsolute(normalized)) {
    const rel = relative(resolve(gameRoot), normalized).replace(/\\/g, '/')
    if (rel !== '' && !rel.startsWith('../') && rel !== '..') return rel
  }
  return normalized.replace(/^\.\//, '')
}

function displayFile(file: string, gameRoot: string): string {
  return normalizeFile(file, gameRoot)
}

function normalizeMessage(message: string, sourceRoot: string): string {
  let result = message
  for (const variant of new Set([sourceRoot, sourceRoot.replace(/\\/g, '/'), sourceRoot.replace(/\//g, '\\')])) {
    if (variant === '') continue
    const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    result = result.replace(new RegExp(escaped, 'gi'), '<root>')
  }
  return result
}

function keyOf(entry: Pick<BaselineEntry, 'kind' | 'severity' | 'file' | 'message'>, gameRoot: string): string {
  return [
    entry.kind,
    String(entry.severity),
    normalizeFile(entry.file, gameRoot).toLowerCase(),
    entry.message,
  ].join('\u0000')
}

function entryFrom(
  entry: { kind: string; severity: number; file: string; line: number; message: string; count: number },
  sourceRoot: string,
): BaselineEntry {
  return {
    kind: entry.kind,
    severity: entry.severity,
    file: displayFile(entry.file, sourceRoot),
    line: entry.line,
    message: normalizeMessage(entry.message, sourceRoot),
    count: entry.count,
  }
}

/**
 * Build a baseline from a parsed log.
 * @param parsed - parsed engine log (only diagnostics are used).
 * @param context - project root and engine identity.
 * @returns a deterministic baseline file object.
 */
export function buildBaseline(parsed: Pick<LogSession, 'diagnostics'>, context: BaselineContext): BaselineFile {
  const sourceRoot = context.sourceRoot ?? context.gameRoot
  const map = new Map<string, BaselineEntry>()
  for (const diagnostic of parsed.diagnostics) {
    const display = displayFile(diagnostic.file, sourceRoot)
    const base = {
      kind: diagnostic.kind,
      severity: diagnostic.severity,
      file: display,
      line: diagnostic.line,
      message: normalizeMessage(diagnostic.message, sourceRoot),
      count: 1,
    }
    const key = keyOf(base, sourceRoot)
    const previous = map.get(key)
    if (previous === undefined) map.set(key, base)
    else previous.count += 1
  }
  const entries = [...map.values()].sort((a, b) =>
    a.file.localeCompare(b.file)
    || a.kind.localeCompare(b.kind)
    || a.message.localeCompare(b.message)
    || a.severity - b.severity,
  )
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    engineFile: basename(context.engineFile),
    ...(context.engineVersion === undefined ? {} : { engineVersion: context.engineVersion }),
    gameRoot: resolve(context.gameRoot),
    ...(context.full !== true && isTruncatedDiagnostics(parsed.diagnostics.length) ? { truncated: true } : {}),
    entries,
  }
}

/**
 * Compare current diagnostics with a stored baseline.
 * @param current - current parsed log.
 * @param baseline - stored baseline.
 * @param gameRoot - project root used to normalize paths.
 * @returns counts and bounded samples.
 */
export function diffBaseline(
  current: Pick<LogSession, 'diagnostics'>,
  baseline: BaselineFile,
  gameRoot: string,
  sourceRoot = gameRoot,
  full = false,
): BaselineComparison {
  const currentMap = new Map<string, BaselineEntry>()
  for (const diagnostic of current.diagnostics) {
    const entry = entryFrom(
      {
        kind: diagnostic.kind,
        severity: diagnostic.severity,
        file: diagnostic.file,
        line: diagnostic.line,
        message: diagnostic.message,
        count: 1,
      },
      sourceRoot,
    )
    const key = keyOf(entry, sourceRoot)
    const previous = currentMap.get(key)
    if (previous === undefined) currentMap.set(key, entry)
    else previous.count += 1
  }

  const baselineMap = new Map<string, BaselineEntry>()
  for (const entry of baseline.entries) baselineMap.set(keyOf(entry, sourceRoot), entry)

  const newDiagnostics: BaselineDiagnostic[] = []
  const removedDiagnostics: BaselineDiagnostic[] = []
  let newCount = 0
  let removedCount = 0
  let unchangedCount = 0

  for (const [key, entry] of currentMap) {
    const before = baselineMap.get(key)
    const previousCount = before?.count ?? 0
    const delta = entry.count - previousCount
    if (delta > 0) {
      newDiagnostics.push({ ...entry, count: delta })
      newCount += delta
    }
    unchangedCount += Math.min(entry.count, previousCount)
  }

  for (const [key, entry] of baselineMap) {
    const after = currentMap.get(key)
    const removed = entry.count - (after?.count ?? 0)
    if (removed > 0) {
      removedDiagnostics.push({ ...entry, count: removed })
      removedCount += removed
    }
  }

  const bySeverity = (a: BaselineDiagnostic, b: BaselineDiagnostic): number =>
    a.severity - b.severity || a.file.localeCompare(b.file) || a.message.localeCompare(b.message)

  newDiagnostics.sort(bySeverity)
  removedDiagnostics.sort(bySeverity)

  return {
    mode: 'compare',
    path: '',
    created: false,
    newDiagnostics: newDiagnostics.slice(0, MAX_SAMPLES),
    removedDiagnostics: removedDiagnostics.slice(0, MAX_SAMPLES),
    newCount,
    removedCount,
    unchangedCount,
    ...(baseline.truncated === true || (!full && isTruncatedDiagnostics(current.diagnostics.length)) ? { truncated: true } : {}),
  }
}

/**
 * Count new diagnostics that meet the failure threshold.
 * @param comparison - diff result.
 * @param failOnNew - `none`, `severe` (Lv1/Lv2) or `any`.
 * @returns number of occurrences that should fail the run.
 */
export function newSevereCount(comparison: BaselineComparison, failOnNew: FailOnNew): number {
  if (failOnNew === 'none') return 0
  if (failOnNew === 'any') return comparison.newCount
  return comparison.newDiagnostics
    .filter(item => item.severity === 1 || item.severity === 2)
    .reduce((sum, item) => sum + item.count, 0)
}

/**
 * Read a baseline; a missing file is not an error.
 * @param path - baseline JSON path.
 * @returns data, or an error string for corrupt/unreadable files.
 */
export async function loadBaseline(path: string): Promise<{ data?: BaselineFile; error?: string }> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    return { error: `读取基线失败：${errorText(error)}` }
  }
  try {
    const parsed = JSON.parse(text) as Partial<BaselineFile>
    if (parsed.version !== 1 || !Array.isArray(parsed.entries)) {
      return { error: '基线格式无效（version/entries 不匹配）' }
    }
    const entries: BaselineEntry[] = []
    for (const entry of parsed.entries) {
      if (
        typeof entry?.kind !== 'string'
        || typeof entry.severity !== 'number'
        || typeof entry.file !== 'string'
        || typeof entry.line !== 'number'
        || typeof entry.message !== 'string'
        || typeof entry.count !== 'number'
      ) {
        return { error: '基线格式无效（条目字段缺失）' }
      }
      entries.push({
        kind: entry.kind,
        severity: entry.severity,
        file: entry.file,
        line: entry.line,
        message: entry.message,
        count: entry.count,
      })
    }
    return {
      data: {
        version: 1,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
        engineFile: typeof parsed.engineFile === 'string' ? parsed.engineFile : '',
        ...(typeof parsed.engineVersion === 'string' ? { engineVersion: parsed.engineVersion } : {}),
        gameRoot: typeof parsed.gameRoot === 'string' ? parsed.gameRoot : '',
        ...(parsed.truncated === true ? { truncated: true } : {}),
        entries,
      },
    }
  } catch (error) {
    return { error: `解析基线失败：${errorText(error)}` }
  }
}

/**
 * Write a baseline atomically enough for a diagnostic cache.
 * @param path - baseline JSON path.
 * @param data - baseline contents.
 */
export async function saveBaseline(path: string, data: BaselineFile): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  try {
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    await rm(path, { force: true })
    await rename(temp, path)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

/** Default baseline directory, outside the game project. */
export function resolveBaselineDir(configured?: string): string {
  const value = configured?.trim() ?? ''
  return value === '' ? join(homedir(), '.dsh-era-harness', 'baselines') : resolve(value)
}

/** Stable filename for one project + engine pair. */
/** Stable key for one project + engine + optional compile scope. */
export function baselineKey(gameRoot: string, engineFile: string, scope = ''): string {
  const material = `${resolve(gameRoot).toLowerCase()}|${basename(engineFile).toLowerCase()}${scope === '' ? '' : `|${scope}`}`
  const digest = createHash('sha256')
    .update(material)
    .digest('hex')
    .slice(0, 16)
  return `${digest}.json`
}

/** Full path for one project + engine + optional compile scope. */
export function baselinePath(dir: string, gameRoot: string, engineFile: string, scope = ''): string {
  return join(dir, baselineKey(gameRoot, engineFile, scope))
}

/** Chinese one-line summary for the self-test report. */
export function formatBaselineSummary(comparison: BaselineComparison): string {
  const suffix = comparison.truncated === true ? `（诊断达到 ${DIAGNOSTIC_CAP} 上限，基线不完整）` : ''
  if (comparison.created) return `已记录基线${suffix}`
  return `对比基线：新增 ${comparison.newCount}，消失 ${comparison.removedCount}，未变 ${comparison.unchangedCount}${suffix}`
}
