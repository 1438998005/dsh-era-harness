/**
 * Backup creation + manifest validation for the updater.
 * Layout: `<gameRoot>/_备份/update_backup_<YYYYMMDD>_<HHmm>_<branch><version>/`
 * with `manifest.json`, `state-before.json` (or `null`) and `files/<relPath>`.
 *
 * @module dsh-era-harness/domain/update/backup
 */

import { lstatSync } from 'node:fs'
import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { isInsideRoot } from '../path.ts'
import { BACKUP_PREFIX, BACKUP_ROOT_NAME } from './constants.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'
import { isProtectedPath, normalizeRelPath, safeJoin, sha256File } from './hash.ts'
import type {
  BackupAction,
  BackupManifest,
  UpdateConflict,
  UpdatePlan,
  UpdateSourceDescriptor,
  UpdateStateV2,
} from './types.ts'

export interface ResolvedActions {
  writes: string[]
  deletes: string[]
  conflictsResolved: number
  unresolved: UpdateConflict[]
}

/** Apply user conflict choices to plan lists. `mine` keeps local, `theirs` takes upstream. */
export function resolvePlanActions(
  plan: UpdatePlan,
  resolutions: Record<string, unknown> | undefined,
): ResolvedActions {
  const writes = new Set<string>([...plan.added, ...plan.updated])
  const deletes = new Set<string>(plan.deleted)
  const unresolved: UpdateConflict[] = []
  let conflictsResolved = 0
  for (const conflict of plan.conflicts) {
    const choice = resolutions?.[conflict.path]
    if (choice !== 'mine' && choice !== 'theirs') {
      unresolved.push(conflict)
      continue
    }
    conflictsResolved += 1
    if (choice === 'mine') continue // keep local state (including a local deletion)
    if (conflict.reason === 'deleted-upstream') deletes.add(conflict.path)
    else writes.add(conflict.path)
  }
  for (const path of writes) deletes.delete(path)
  return {
    writes: [...writes].sort((a, b) => a.localeCompare(b)),
    deletes: [...deletes].sort((a, b) => a.localeCompare(b)),
    conflictsResolved,
    unresolved,
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Human-sortable backup directory name. */
export function makeBackupDirName(now: Date, branch: string, version?: string): string {
  const y = now.getFullYear()
  const m = pad2(now.getMonth() + 1)
  const d = pad2(now.getDate())
  const hh = pad2(now.getHours())
  const mm = pad2(now.getMinutes())
  const safeBranch = branch.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'local'
  const safeVersion = (version ?? 'unknown').replace(/[^A-Za-z0-9._-]+/g, '') || 'unknown'
  return `${BACKUP_PREFIX}${y}${m}${d}_${hh}${mm}_${safeBranch}${safeVersion}`
}

function backupBranchOf(source: UpdateSourceDescriptor): string {
  if (source.kind === 'gitgud') return source.branch ?? 'develop'
  return 'local'
}

function backupRootBad(backupRoot: string): UpdateError {
  return new UpdateError(
    UPDATE_ERROR_CODES.BAD_BACKUP,
    `更新备份目录 _备份 不是普通目录（可能是符号链接或文件），拒绝读写：${backupRoot}`,
  )
}

async function assertBackupRootIsRealDir(backupRoot: string, allowMissing: boolean): Promise<boolean> {
  const info = await lstat(backupRoot).catch((error: unknown) => {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT' && allowMissing) return undefined
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `无法检查更新备份目录 _备份：${String(error)}`)
  })
  if (info === undefined) return false
  if (info.isSymbolicLink() || !info.isDirectory()) throw backupRootBad(backupRoot)
  return true
}

function isRealDirSync(path: string): boolean {
  try {
    const info = lstatSync(path)
    return info.isDirectory() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

async function allocateBackupDir(gameRoot: string, baseName: string): Promise<{ backupDir: string; backupRelative: string }> {
  const root = resolve(gameRoot)
  const backupRoot = join(root, BACKUP_ROOT_NAME)
  const existed = await assertBackupRootIsRealDir(backupRoot, true)
  if (!existed) await mkdir(backupRoot, { recursive: true })
  if (!(await assertBackupRootIsRealDir(backupRoot, false))) throw backupRootBad(backupRoot)
  for (let attempt = 1; attempt <= 100; attempt += 1) {
    const name = attempt === 1 ? baseName : `${baseName}_${attempt}`
    const dir = join(backupRoot, name)
    try {
      await mkdir(dir)
      const info = await lstat(dir)
      if (info.isSymbolicLink() || !info.isDirectory()) throw backupRootBad(backupRoot)
      return { backupDir: dir, backupRelative: `${BACKUP_ROOT_NAME}/${name}` }
    } catch (error) {
      if (error instanceof UpdateError) throw error
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'EEXIST') {
        throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法创建更新备份目录：${String(error)}`)
      }
    }
  }
  throw new UpdateError(UPDATE_ERROR_CODES.IO, '无法创建不重名的更新备份目录。')
}

export interface CreateBackupOptions {
  gameRoot: string
  plan: UpdatePlan
  writes: string[]
  deletes: string[]
  /** Upstream hash per write path (for manifest's `newSha256`). */
  newHashes?: Map<string, string>
  stateBefore?: UpdateStateV2
  now?: Date
}

export interface CreatedBackup {
  backupDir: string
  backupRelative: string
  manifest: BackupManifest
}

/** Copy every affected pre-existing file into a fresh backup directory + write manifest/state. */
export async function createBackup(options: CreateBackupOptions): Promise<CreatedBackup> {
  const gameRoot = resolve(options.gameRoot)
  const now = options.now ?? new Date()
  const name = makeBackupDirName(now, backupBranchOf(options.plan.source), options.plan.currentVersion)
  const { backupDir, backupRelative } = await allocateBackupDir(gameRoot, name)
  const actions: BackupAction[] = []
  try {
    const all = [
      ...options.writes.map(path => ({ path, action: 'write' as const })),
      ...options.deletes.map(path => ({ path, action: 'delete' as const })),
    ].sort((a, b) => a.path.localeCompare(b.path))
    for (const item of all) {
      if (isProtectedPath(item.path)) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `拒绝备份受保护路径：${item.path}`)
      }
      const sourceAbs = safeJoin(gameRoot, item.path)
      let existedBefore = false
      let oldSha256: string | undefined
      const info = await lstat(sourceAbs).catch(() => undefined)
      if (info !== undefined) {
        if (info.isSymbolicLink() || !info.isFile()) {
          throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `目标路径不是普通文件：${item.path}`)
        }
        existedBefore = true
        oldSha256 = await sha256File(sourceAbs)
        const copyTarget = safeJoin(backupDir, `files/${item.path}`)
        await mkdir(dirname(copyTarget), { recursive: true })
        await copyFile(sourceAbs, copyTarget)
      } else if (item.action === 'delete') {
        // Deletion target already missing: still record the action for transparency.
        existedBefore = false
      }
      const action: BackupAction = { path: item.path, action: item.action, existedBefore }
      if (oldSha256 !== undefined) action.oldSha256 = oldSha256
      if (item.action === 'write') {
        const newSha = options.newHashes?.get(item.path)
        if (newSha !== undefined) action.newSha256 = newSha
      }
      actions.push(action)
    }
    const manifest: BackupManifest = {
      schemaVersion: 1,
      createdAt: now.toISOString(),
      gameRoot,
      source: options.plan.source,
      branch: backupBranchOf(options.plan.source),
      actions,
    }
    if (options.plan.gameVersion !== undefined) manifest.gameVersion = options.plan.gameVersion
    if (options.plan.currentVersion !== undefined) manifest.currentVersion = options.plan.currentVersion
    await writeFile(join(backupDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    await writeFile(
      join(backupDir, 'state-before.json'),
      `${JSON.stringify(options.stateBefore ?? null, null, 2)}\n`,
      'utf8',
    )
    return { backupDir, backupRelative, manifest }
  } catch (error) {
    // A half-written backup is useless and confusing; remove it best-effort.
    const { rm } = await import('node:fs/promises')
    await rm(backupDir, { recursive: true, force: true }).catch(() => undefined)
    if (error instanceof UpdateError) throw error
    throw new UpdateError(UPDATE_ERROR_CODES.IO, `创建更新备份失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Validate parsed manifest JSON. */
export function parseBackupManifest(raw: string): BackupManifest | undefined {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined
  const record = data as Record<string, unknown>
  if (record.schemaVersion !== 1) return undefined
  if (typeof record.createdAt !== 'string' || typeof record.gameRoot !== 'string') return undefined
  if (typeof record.source !== 'object' || record.source === null) return undefined
  if (!Array.isArray(record.actions)) return undefined
  const actions: BackupAction[] = []
  for (const entry of record.actions) {
    if (typeof entry !== 'object' || entry === null) return undefined
    const action = entry as Record<string, unknown>
    const rel = normalizeRelPath(action.path)
    if (rel === undefined || rel !== action.path) return undefined
    if (action.action !== 'write' && action.action !== 'delete') return undefined
    if (typeof action.existedBefore !== 'boolean') return undefined
    const out: BackupAction = { path: rel, action: action.action, existedBefore: action.existedBefore }
    if (typeof action.oldSha256 === 'string') out.oldSha256 = action.oldSha256
    if (typeof action.newSha256 === 'string') out.newSha256 = action.newSha256
    actions.push(out)
  }
  const manifest: BackupManifest = {
    schemaVersion: 1,
    createdAt: record.createdAt,
    gameRoot: record.gameRoot,
    source: record.source as UpdateSourceDescriptor,
    branch: typeof record.branch === 'string' ? record.branch : 'local',
    actions,
  }
  if (typeof record.gameVersion === 'string') manifest.gameVersion = record.gameVersion
  if (typeof record.currentVersion === 'string') manifest.currentVersion = record.currentVersion
  return manifest
}

/** Read and validate a backup manifest; readable BAD_BACKUP errors on damage. */
export async function readBackupManifest(backupDir: string): Promise<BackupManifest> {
  let raw: string
  try {
    raw = await readFile(join(backupDir, 'manifest.json'), 'utf8')
  } catch (error) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `更新备份缺少 manifest.json：${backupDir}（${String(error)}）`)
  }
  const manifest = parseBackupManifest(raw)
  if (manifest === undefined) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `更新备份的 manifest.json 损坏：${backupDir}`)
  }
  return manifest
}

/** Find the newest backup directory under `<gameRoot>/_备份`. */
export async function findLatestBackup(gameRoot: string): Promise<{ backupDir: string; backupRelative: string }> {
  const root = resolve(gameRoot)
  const backupRoot = join(root, BACKUP_ROOT_NAME)
  if (!(await assertBackupRootIsRealDir(backupRoot, true))) {
    throw new UpdateError(UPDATE_ERROR_CODES.NO_BACKUP, '还没有可撤销的更新备份（_备份 目录里没有 update_backup_*）。')
  }
  let entries
  try {
    entries = await readdir(backupRoot, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
      throw new UpdateError(UPDATE_ERROR_CODES.NO_BACKUP, '还没有可撤销的更新备份（_备份 目录里没有 update_backup_*）。')
    }
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `无法读取更新备份目录 _备份：${String(error)}`)
  }
  const dirs = entries
    .filter(entry => entry.isDirectory() && !entry.isSymbolicLink() && entry.name.startsWith(BACKUP_PREFIX))
    .map(entry => entry.name)
    .sort((a, b) => b.localeCompare(a))
  if (dirs.length === 0) {
    throw new UpdateError(UPDATE_ERROR_CODES.NO_BACKUP, '还没有可撤销的更新备份（_备份 目录里没有 update_backup_*）。')
  }
  const name = dirs[0]!
  const backupDir = join(backupRoot, name)
  if (!isRealDirSync(backupDir)) throw backupRootBad(backupRoot)
  return { backupDir, backupRelative: `${BACKUP_ROOT_NAME}/${name}` }
}

/** Resolve an explicit backupDir (absolute or relative to gameRoot), requiring it inside `_备份/`. */
export function resolveBackupDir(gameRoot: string, backupDir: string): { backupDir: string; backupRelative: string } {
  const root = resolve(gameRoot)
  const backupRoot = join(root, BACKUP_ROOT_NAME)
  const backupInfo = (() => {
    try {
      return lstatSync(backupRoot)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT') return undefined
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `无法检查更新备份目录 _备份：${String(error)}`)
    }
  })()
  if (backupInfo !== undefined && (backupInfo.isSymbolicLink() || !backupInfo.isDirectory())) {
    throw backupRootBad(backupRoot)
  }
  const candidate = isAbsolute(backupDir) ? resolve(backupDir) : resolve(root, backupDir)
  if (!isInsideRoot(backupRoot, candidate) || resolve(candidate) === resolve(backupRoot)) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份目录必须位于游戏的 _备份 目录内：${backupDir}`)
  }
  const rel = candidate.slice(resolve(backupRoot).length).replace(/^[\\/]+/, '').replace(/\\/g, '/')
  if (rel === '' || !rel.startsWith(BACKUP_PREFIX)) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `不是更新备份目录（需要 update_backup_* 名称）：${backupDir}`)
  }
  return { backupDir: candidate, backupRelative: `${BACKUP_ROOT_NAME}/${rel}` }
}