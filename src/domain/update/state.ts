/**
 * Reading/writing `.era-harness/update-state.json` (schemaVersion 2).
 *
 * @module dsh-era-harness/domain/update/state
 */

import { randomBytes } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { HARNESS_DIR, STATE_CANON_VERSION, STATE_SCHEMA_VERSION, UPDATE_STATE_FILE } from './constants.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'
import { ensureRealInternalDir, normalizeRelPath } from './hash.ts'
import type { UpdateFileRecord, UpdateSourceDescriptor, UpdateStateV2 } from './types.ts'

export function updateStatePath(gameRoot: string): string {
  return join(resolve(gameRoot), ...UPDATE_STATE_FILE.split('/'))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseSource(value: unknown): UpdateSourceDescriptor | undefined {
  if (!isRecord(value)) return undefined
  const kind = value.kind
  if (kind !== 'gitgud' && kind !== 'dir' && kind !== 'tar') return undefined
  const source: UpdateSourceDescriptor = { kind }
  if (typeof value.url === 'string' && value.url !== '') source.url = value.url
  if (typeof value.branch === 'string' && value.branch !== '') source.branch = value.branch
  if (typeof value.path === 'string' && value.path !== '') source.path = value.path
  return source
}

/** Parse raw JSON text into a schemaVersion 2 state, or undefined when corrupt/unsupported. */
export function parseUpdateState(raw: string): UpdateStateV2 | undefined {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (!isRecord(data)) return undefined
  if (data.schemaVersion !== STATE_SCHEMA_VERSION) return undefined
  if (data.canonVersion !== undefined && data.canonVersion !== STATE_CANON_VERSION) return undefined
  const source = parseSource(data.source)
  if (source === undefined) return undefined
  if (typeof data.appliedAt !== 'string' || data.appliedAt.trim() === '') return undefined
  if (!isRecord(data.files)) return undefined
  const files: Record<string, UpdateFileRecord> = {}
  for (const [rawPath, value] of Object.entries(data.files)) {
    const rel = normalizeRelPath(rawPath)
    if (rel === undefined || rel !== rawPath) return undefined
    if (!isRecord(value)) return undefined
    const size = value.size
    const sha256 = value.sha256
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 0) return undefined
    if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256)) return undefined
    files[rel] = { size, sha256: sha256.toLowerCase() }
  }
  const state: UpdateStateV2 = {
    schemaVersion: STATE_SCHEMA_VERSION,
    canonVersion: STATE_CANON_VERSION,
    source,
    appliedAt: data.appliedAt,
    files,
  }
  if (typeof data.gameVersion === 'string' && data.gameVersion !== '') state.gameVersion = data.gameVersion
  if (typeof data.lastBackup === 'string' && data.lastBackup !== '') state.lastBackup = data.lastBackup
  return state
}

/** Read state; missing file => undefined, corrupt/unsupported => readable BAD_STATE error. */
export async function readUpdateState(gameRoot: string): Promise<UpdateStateV2 | undefined> {
  const path = updateStatePath(gameRoot)
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return undefined
    throw new UpdateError(UPDATE_ERROR_CODES.IO, `读取更新状态失败：${String(error)}`)
  }
  const parsed = parseUpdateState(raw)
  if (parsed === undefined) {
    throw new UpdateError(
      UPDATE_ERROR_CODES.BAD_STATE,
      `更新状态文件损坏或版本不兼容：${path}。请先把该文件改名备份后重试（更新器不会自动删除它）。`,
    )
  }
  return parsed
}

/** Atomic write of the state file (tmp + rename in the same directory). */
export async function writeUpdateState(gameRoot: string, state: UpdateStateV2): Promise<void> {
  const path = updateStatePath(gameRoot)
  const tmp = join(dirname(path), `.update-state-${process.pid}-${randomBytes(4).toString('hex')}.tmp`)
  try {
    await ensureRealInternalDir(gameRoot, HARNESS_DIR)
    await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await rename(tmp, path)
  } catch (error) {
    await unlink(tmp).catch(() => undefined)
    throw new UpdateError(UPDATE_ERROR_CODES.IO, `写入更新状态失败：${String(error)}`)
  }
}

/** Remove the state file (rollback to "no baseline"). */
export async function removeUpdateState(gameRoot: string): Promise<void> {
  try {
    await unlink(updateStatePath(gameRoot))
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
      throw new UpdateError(UPDATE_ERROR_CODES.IO, `删除更新状态失败：${String(error)}`)
    }
  }
}