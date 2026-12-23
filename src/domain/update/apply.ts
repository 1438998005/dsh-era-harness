/**
 * Update orchestration: check, apply (with backup + lock + atomic writes) and
 * rollback (restore files + previous state). Trimmed dsh version: no model
 * merge workbench, conflicts are resolved explicitly as `mine` / `theirs`.
 *
 * @module dsh-era-harness/domain/update/apply
 */

import { randomBytes } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import {
  isProtectedPath,
  normalizeRelPath,
  safeJoin,
  sha256Buffer,
  assertSafeTarget,
  ensureRealInternalDir,
} from './hash.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'
import { buildUpdatePlan, canonicalSourceDescriptor } from './diff.ts'
import {
  createBackup,
  findLatestBackup,
  readBackupManifest,
  resolveBackupDir,
  resolvePlanActions,
} from './backup.ts'
import { HARNESS_DIR, UPDATE_LOCK_FILE } from './constants.ts'
import { parseNowVersion, type UpdateSource } from './source.ts'
import { parseUpdateState, readUpdateState, removeUpdateState, updateStatePath, writeUpdateState } from './state.ts'
import type {
  SourceFileInfo,
  UpdateApplyReport,
  UpdateFileRecord,
  UpdatePlan,
  UpdateRollbackReport,
  UpdateStateV2,
} from './types.ts'

async function assertGameRoot(gameRoot: string): Promise<string> {
  const root = resolve(gameRoot)
  const info = await lstat(root).catch(() => undefined)
  if (info === undefined || !info.isDirectory()) {
    throw new UpdateError(UPDATE_ERROR_CODES.NO_ROOT, `游戏目录不存在或不是目录：${root}`)
  }
  return root
}

async function readCurrentVersion(gameRoot: string): Promise<string | undefined> {
  try {
    const text = await readFile(safeJoin(gameRoot, 'ERB/DIM.ERH'), 'utf8')
    return parseNowVersion(text)
  } catch {
    return undefined
  }
}

async function readGameVersionFromSource(source: UpdateSource, files: Map<string, SourceFileInfo>): Promise<string | undefined> {
  if (!files.has('ERB/DIM.ERH')) return undefined
  try {
    const text = (await source.readFile('ERB/DIM.ERH')).toString('utf8')
    return parseNowVersion(text)
  } catch {
    return undefined
  }
}

export interface CheckUpdateOptions {
  gameRoot: string
  source: UpdateSource
  state?: UpdateStateV2
  now?: Date
}

/** Read state, list source files, parse versions and compute the plan (read-only). */
export async function checkForUpdate(options: CheckUpdateOptions): Promise<UpdatePlan> {
  const gameRoot = await assertGameRoot(options.gameRoot)
  const state = options.state ?? await readUpdateState(gameRoot)
  const sourceFiles = await options.source.listFiles()
  const gameVersion = await readGameVersionFromSource(options.source, sourceFiles)
  const currentVersion = await readCurrentVersion(gameRoot)
  return buildUpdatePlan({
    gameRoot,
    sourceFiles,
    source: options.source.descriptor,
    ...(state === undefined ? {} : { state }),
    ...(gameVersion === undefined ? {} : { gameVersion }),
    ...(currentVersion === undefined ? {} : { currentVersion }),
    now: options.now ?? new Date(),
  })
}

async function acquireLock(gameRoot: string, action: 'apply' | 'rollback', payload: Record<string, unknown>): Promise<() => Promise<void>> {
  const lockPath = safeJoin(gameRoot, UPDATE_LOCK_FILE)
  await ensureRealInternalDir(gameRoot, HARNESS_DIR)
  let handle
  try {
    handle = await open(lockPath, 'wx')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'EEXIST') {
      throw new UpdateError(
        UPDATE_ERROR_CODES.LOCKED,
        `另一个更新或回滚正在进行中（检测到锁文件：${lockPath}）。如果确认没有更新在运行，请手动删除该锁文件后重试。`,
      )
    }
    throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法创建更新锁：${String(error)}`)
  }
  try {
    await handle.writeFile(`${JSON.stringify({ pid: process.pid, action, createdAt: new Date().toISOString(), ...payload }, null, 2)}\n`, 'utf8')
  } finally {
    await handle.close().catch(() => undefined)
  }
  return async () => {
    await unlink(lockPath).catch(() => undefined)
  }
}

async function atomicWriteBuffer(target: string, data: Buffer): Promise<void> {
  const dir = dirname(target)
  const tmp = join(dir, `.era-update-${process.pid}-${randomBytes(4).toString('hex')}.tmp`)
  await mkdir(dir, { recursive: true })
  try {
    await writeFile(tmp, data)
    await rename(tmp, target)
  } catch (error) {
    await unlink(tmp).catch(() => undefined)
    throw error
  }
}

export interface ApplyUpdateOptions {
  gameRoot: string
  source: UpdateSource
  expectedPlanHash?: string
  resolutions?: Record<string, unknown>
  dryRun?: boolean
  now?: Date
}

/** Apply the updater plan. Conflicts not in `resolutions` block a non-dry run. */
export async function applyUpdate(options: ApplyUpdateOptions): Promise<UpdateApplyReport> {
  const gameRoot = await assertGameRoot(options.gameRoot)
  const now = options.now ?? new Date()
  const dryRun = options.dryRun === true
  // Non-dry runs take the lock before reading state or listing the source:
  // otherwise two concurrent applies can both plan against the same baseline
  // and the second one overwrites the first one's result once the lock frees.
  // A dry run stays lock-free and never creates `.era-harness`.
  const release = dryRun ? undefined : await acquireLock(gameRoot, 'apply', {})
  try {
    const previousState = await readUpdateState(gameRoot)
    const sourceFiles = await options.source.listFiles()
    const gameVersion = await readGameVersionFromSource(options.source, sourceFiles)
    const currentVersion = await readCurrentVersion(gameRoot)
    const plan = await buildUpdatePlan({
      gameRoot,
      sourceFiles,
      source: options.source.descriptor,
      ...(previousState === undefined ? {} : { state: previousState }),
      ...(gameVersion === undefined ? {} : { gameVersion }),
      ...(currentVersion === undefined ? {} : { currentVersion }),
      now,
    })

    if (options.expectedPlanHash !== undefined && options.expectedPlanHash !== '' && options.expectedPlanHash !== plan.planHash) {
      throw new UpdateError(
        UPDATE_ERROR_CODES.STALE_PLAN,
        '更新计划已过期（本地文件或更新源在检查之后发生了变化），请重新调用 era_update_check 查看最新计划。',
      )
    }

    const actions = resolvePlanActions(plan, options.resolutions)
    if (dryRun) {
      await assertSafeTarget(gameRoot, 'ERB/DIM.ERH') // root readability precheck (path may not exist yet, still safe)
      for (const rel of [...actions.writes, ...actions.deletes]) {
        await assertSafeTarget(gameRoot, rel)
      }
      for (const rel of actions.writes) {
        if (!sourceFiles.has(rel)) {
          throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `更新源缺少计划写入的文件：${rel}`)
        }
      }
      const nowVersionText = currentVersion !== undefined ? `当前版本 ${currentVersion}` : '当前版本未知'
      const targetVersionText = gameVersion !== undefined ? ` → 目标版本 ${gameVersion}` : ''
      const unresolvedText = actions.unresolved.length > 0
        ? `；还有 ${actions.unresolved.length} 个冲突未决定，正式应用前需要提供 resolutions`
        : ''
      return {
        applied: false,
        dryRun: true,
        plan,
        written: actions.writes.length,
        deleted: actions.deletes.length,
        conflictsResolved: actions.conflictsResolved,
        message: `预演（未写盘）：将写入 ${actions.writes.length} 个、删除 ${actions.deletes.length} 个文件（${nowVersionText}${targetVersionText}）${unresolvedText}。`,
      }
    }

    if (actions.unresolved.length > 0) {
      const paths = actions.unresolved.map(conflict => conflict.path)
      throw new UpdateError(
        UPDATE_ERROR_CODES.NEEDS_RESOLUTION,
        `还有 ${actions.unresolved.length} 个冲突未决定，请为每个冲突提供 resolutions（mine 保留本地 / theirs 用社区版）：${paths.slice(0, 10).join('、')}${paths.length > 10 ? ' 等' : ''}。`,
        { paths, conflicts: actions.unresolved },
      )
    }

    if (actions.writes.length === 0 && actions.deletes.length === 0) {
      const baselineCurrent = previousState !== undefined
        && previousState.gameVersion === plan.gameVersion
        && sameBaseline(previousState, sourceFiles, plan.source)
      if (!baselineCurrent) {
        // No files need writing (local already matches upstream, or conflicts were
        // all kept as `mine`): still record the upstream snapshot as the new base
        // so the same conflicts are not raised again.
        const state = buildNextState(plan, sourceFiles, now, previousState?.lastBackup)
        await writeUpdateState(gameRoot, state)
        return {
          applied: true,
          plan,
          written: 0,
          deleted: 0,
          conflictsResolved: actions.conflictsResolved,
          state,
          message: `没有需要写入的文件${plan.gameVersion !== undefined ? `（当前版本 ${plan.gameVersion}）` : ''}：${actions.conflictsResolved > 0 ? '冲突均选择保留本地，已更新基线；' : '已记录当前基线；'}保留的本地修改之后会按本地独有改动处理。`,
        }
      }
      return {
        applied: false,
        plan,
        written: 0,
        deleted: 0,
        conflictsResolved: actions.conflictsResolved,
        message: `没有需要应用的变化（已经是最新的，或冲突均选择保留本地）。`,
      }
    }

    const newHashes = new Map<string, string>()
    for (const rel of actions.writes) {
      const info = sourceFiles.get(rel)
      if (info === undefined) throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `更新源缺少计划写入的文件：${rel}`)
      newHashes.set(rel, info.sha256.toLowerCase())
    }

    for (const rel of [...actions.writes, ...actions.deletes]) {
      if (isProtectedPath(rel)) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `拒绝写入受保护路径：${rel}`)
      }
      await assertSafeTarget(gameRoot, rel)
    }
    const backup = await createBackup({
      gameRoot,
      plan,
      writes: actions.writes,
      deletes: actions.deletes,
      newHashes,
      ...(previousState === undefined ? {} : { stateBefore: previousState }),
      now,
    })
    let written = 0
    let deleted = 0
    const total = actions.writes.length + actions.deletes.length
    try {
      for (const rel of actions.writes) {
        const data = await options.source.readFile(rel)
        const actual = sha256Buffer(data)
        const expected = newHashes.get(rel)
        if (expected !== undefined && actual !== expected) {
          throw new UpdateError(
            UPDATE_ERROR_CODES.STALE_PLAN,
            `更新源文件在应用过程中发生变化：${rel}，请重新检查更新。`,
          )
        }
        const target = await assertSafeTarget(gameRoot, rel)
        await atomicWriteBuffer(target, data)
        written += 1
      }
      for (const rel of actions.deletes) {
        const target = await assertSafeTarget(gameRoot, rel)
        try {
          const info = await lstat(target)
          if (info.isDirectory() || info.isSymbolicLink()) {
            throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `删除目标不是普通文件：${rel}`)
          }
          await unlink(target)
          deleted += 1
        } catch (error) {
          if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') continue
          throw error
        }
      }
      const state = buildNextState(plan, sourceFiles, now, backup.backupRelative)
      await writeUpdateState(gameRoot, state)
      return {
        applied: true,
        plan,
        backupDir: backup.backupDir,
        backupRelative: backup.backupRelative,
        written,
        deleted,
        conflictsResolved: actions.conflictsResolved,
        state,
        message: `更新完成${plan.gameVersion !== undefined ? `，现在版本 ${plan.gameVersion}` : ''}：写入 ${written} 个、删除 ${deleted} 个文件${actions.conflictsResolved > 0 ? `、处理冲突 ${actions.conflictsResolved} 个` : ''}。备份在：${backup.backupDir}。`,
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      const done = written + deleted
      const code = error instanceof UpdateError ? error.code : UPDATE_ERROR_CODES.IO
      throw new UpdateError(
        code,
        `更新中途失败（已完成 ${done}/${total} 步，写入 ${written}、删除 ${deleted}）：${detail}；备份在 ${backup.backupDir}，可调用 era_update_rollback 撤销。`,
        { backupDir: backup.backupDir, completed: done, total },
      )
    }
  } finally {
    if (release !== undefined) await release()
  }
}

function sameBaseline(
  state: UpdateStateV2,
  sourceFiles: Map<string, SourceFileInfo>,
  source: UpdatePlan['source'],
): boolean {
  if (JSON.stringify(canonicalSourceDescriptor(state.source)) !== JSON.stringify(canonicalSourceDescriptor(source))) return false
  const expectedKeys: string[] = []
  for (const [rel, info] of sourceFiles) {
    if (isProtectedPath(rel)) continue
    expectedKeys.push(rel)
    const record = state.files[rel]
    if (record === undefined || record.sha256.toLowerCase() !== info.sha256.toLowerCase() || record.size !== info.size) {
      return false
    }
  }
  if (expectedKeys.length !== Object.keys(state.files).length) return false
  return true
}

function buildNextState(
  plan: UpdatePlan,
  sourceFiles: Map<string, SourceFileInfo>,
  now: Date,
  lastBackup: string | undefined,
): UpdateStateV2 {
  const files: Record<string, UpdateFileRecord> = {}
  for (const [rel, info] of [...sourceFiles.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (isProtectedPath(rel)) continue
    files[rel] = { size: info.size, sha256: info.sha256.toLowerCase() }
  }
  const state: UpdateStateV2 = {
    schemaVersion: 2,
    canonVersion: 1,
    source: plan.source,
    appliedAt: now.toISOString(),
    files,
  }
  if (plan.gameVersion !== undefined) state.gameVersion = plan.gameVersion
  if (lastBackup !== undefined) state.lastBackup = lastBackup
  return state
}

export interface RollbackUpdateOptions {
  gameRoot: string
  backupDir?: string
  dryRun?: boolean
  now?: Date
}

/** Restore one backup (newest by default): files + prior state. */
export async function rollbackUpdate(options: RollbackUpdateOptions): Promise<UpdateRollbackReport> {
  const gameRoot = await assertGameRoot(options.gameRoot)
  if (options.dryRun === true) return rollbackWithResolvedOptions(gameRoot, options)
  // Lock before selecting the backup: a concurrent apply must not change
  // which backup is "newest" between selection and restore.
  const release = await acquireLock(gameRoot, 'rollback', {})
  try {
    return await rollbackWithResolvedOptions(gameRoot, options)
  } finally {
    await release()
  }
}

async function rollbackWithResolvedOptions(
  gameRoot: string,
  options: RollbackUpdateOptions,
): Promise<UpdateRollbackReport> {
  const target = options.backupDir !== undefined && options.backupDir.trim() !== ''
    ? resolveBackupDir(gameRoot, options.backupDir.trim())
    : await findLatestBackup(gameRoot)
  const backupInfo = await lstat(target.backupDir).catch(() => undefined)
  if (backupInfo === undefined || !backupInfo.isDirectory()) {
    throw new UpdateError(UPDATE_ERROR_CODES.NO_BACKUP, `找不到更新备份目录：${target.backupDir}`)
  }
  const manifest = await readBackupManifest(target.backupDir)
  for (const action of manifest.actions) {
    const rel = normalizeRelPath(action.path)
    if (rel === undefined || rel !== action.path || isProtectedPath(rel)) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份清单包含不安全路径：${String(action.path)}`)
    }
  }

  // Read state-before once for validation on both dry and real rollback.
  let stateRestored: UpdateRollbackReport['stateRestored'] = 'unchanged'
  let stateBeforeText: string | undefined
  const stateBeforePath = join(target.backupDir, 'state-before.json')
  try {
    stateBeforeText = await readFile(stateBeforePath, 'utf8')
  } catch {
    stateRestored = 'unchanged' // older backup without state-before: keep current state
  }
  let stateBefore: UpdateStateV2 | null | undefined
  if (stateBeforeText !== undefined) {
    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(stateBeforeText)
    } catch {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份里的 state-before.json 损坏：${stateBeforePath}`)
    }
    if (parsedJson === null) {
      stateBefore = null
      stateRestored = 'removed'
    } else {
      const parsedState = parseUpdateState(stateBeforeText)
      if (parsedState === undefined) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份里的 state-before.json 不是合法的状态文件：${stateBeforePath}`)
      }
      stateBefore = parsedState
      stateRestored = 'previous'
    }
  }

  const planRestore = manifest.actions.filter(action => action.existedBefore)
  for (const action of planRestore) {
    const backupFile = safeJoin(target.backupDir, `files/${action.path}`)
    const info = await lstat(backupFile).catch(() => undefined)
    if (info === undefined || !info.isFile()) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份缺少原文件：files/${action.path}`)
    }
  }
  const removedCount = manifest.actions.filter(action => action.action === 'write' && !action.existedBefore).length

  if (options.dryRun === true) {
    return {
      rolledBack: false,
      dryRun: true,
      backupDir: target.backupDir,
      backupRelative: target.backupRelative,
      restored: planRestore.length,
      removed: removedCount,
      stateRestored,
      message: `预演回滚（未写盘）：将还原 ${planRestore.length} 个文件、移除 ${removedCount} 个更新新增的文件；状态将${stateRestored === 'previous' ? '恢复为更新前的记录' : stateRestored === 'removed' ? '删除（回到首次更新前）' : '保持不变'}。备份：${target.backupDir}。`,
    }
  }

  let restored = 0
  let removed = 0
  try {
    for (const action of manifest.actions) {
      const targetAbs = await assertSafeTarget(gameRoot, action.path)
      if (action.action === 'write') {
        if (action.existedBefore) {
          const backupFile = safeJoin(target.backupDir, `files/${action.path}`)
          const data = await readFile(backupFile)
          if (action.oldSha256 !== undefined && sha256Buffer(data) !== action.oldSha256.toLowerCase()) {
            throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份文件内容与 manifest 不一致：${action.path}`)
          }
          await atomicWriteBuffer(targetAbs, data)
          restored += 1
        } else {
          try {
            const info = await lstat(targetAbs)
            if (info.isDirectory() || info.isSymbolicLink()) {
              throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `无法移除本次新增的路径（不是普通文件）：${action.path}`)
            }
            await unlink(targetAbs)
            removed += 1
          } catch (error) {
            if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') continue
            throw error
          }
        }
      } else if (action.action === 'delete') {
        if (action.existedBefore) {
          const backupFile = safeJoin(target.backupDir, `files/${action.path}`)
          const data = await readFile(backupFile)
          if (action.oldSha256 !== undefined && sha256Buffer(data) !== action.oldSha256.toLowerCase()) {
            throw new UpdateError(UPDATE_ERROR_CODES.BAD_BACKUP, `备份文件内容与 manifest 不一致：${action.path}`)
          }
          await atomicWriteBuffer(targetAbs, data)
          restored += 1
        }
      }
    }
    if (stateBeforeText !== undefined) {
      if (stateBefore === null) {
        await removeUpdateState(gameRoot)
      } else if (stateBefore !== undefined) {
        await writeUpdateState(gameRoot, stateBefore)
      }
    }
    return {
      rolledBack: true,
      backupDir: target.backupDir,
      backupRelative: target.backupRelative,
      restored,
      removed,
      stateRestored,
      message: `已撤销更新：还原 ${restored} 个文件、移除 ${removed} 个本次新增的文件；状态${stateRestored === 'previous' ? '已恢复为更新前记录' : stateRestored === 'removed' ? '已删除（回到首次更新前）' : '保持不变'}。备份仍保留在：${target.backupDir}。`,
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    const code = error instanceof UpdateError ? error.code : UPDATE_ERROR_CODES.IO
    throw new UpdateError(
      code,
      `撤销更新失败：${detail}；备份仍在 ${target.backupDir}，可以把该目录 files 里的内容手动拷回游戏目录。`,
      { backupDir: target.backupDir },
    )
  }
}

export { updateStatePath }