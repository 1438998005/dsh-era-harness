/**
 * Three-way comparison: base (last applied upstream state) vs local disk vs
 * upstream snapshot. Pure plan construction + local hashing; never writes.
 *
 * @module dsh-era-harness/domain/update/diff
 */

import { lstat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { sha256Buffer, sha256File, isProtectedPath, normalizeRelPath, safeJoin } from './hash.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'
import type {
  SourceFileInfo,
  UpdateConflict,
  UpdatePlan,
  UpdateSourceDescriptor,
  UpdateStateV2,
} from './types.ts'

/** Normalize descriptor field order so plan hashes stay stable. */
export function canonicalSourceDescriptor(source: UpdateSourceDescriptor): UpdateSourceDescriptor {
  const out: UpdateSourceDescriptor = { kind: source.kind }
  if (source.url !== undefined) out.url = source.url
  if (source.branch !== undefined) out.branch = source.branch
  if (source.path !== undefined) out.path = source.path
  return out
}

/** Deterministic plan fingerprint excluding timestamps. */
export function computePlanHash(plan: Omit<UpdatePlan, 'planHash' | 'generatedAt'> & { generatedAt?: string }): string {
  const payload = {
    gameRoot: plan.gameRoot,
    source: canonicalSourceDescriptor(plan.source),
    gameVersion: plan.gameVersion ?? null,
    currentVersion: plan.currentVersion ?? null,
    added: plan.added,
    updated: plan.updated,
    deleted: plan.deleted,
    conflicts: plan.conflicts.map(conflict => ({ path: conflict.path, reason: conflict.reason })),
    protectedSkipped: plan.protectedSkipped,
    unchangedCount: plan.unchangedCount,
  }
  return sha256Buffer(Buffer.from(JSON.stringify(payload), 'utf8'))
}

async function localSha256(gameRoot: string, relPath: string): Promise<string | undefined> {
  const abs = safeJoin(gameRoot, relPath)
  let info
  try {
    info = await lstat(abs)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined
    throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法读取本地文件状态：${relPath}（${String(error)}）`)
  }
  if (info.isSymbolicLink()) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `路径包含符号链接，无法安全比对：${relPath}`)
  }
  if (!info.isFile()) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `目标路径不是普通文件：${relPath}`)
  }
  return sha256File(abs)
}

export interface BuildUpdatePlanOptions {
  gameRoot: string
  sourceFiles: Map<string, SourceFileInfo>
  source: UpdateSourceDescriptor
  state?: UpdateStateV2
  gameVersion?: string
  currentVersion?: string
  now?: Date
}

/** Compare base/local/theirs and return the full plan with summary + hash. */
export async function buildUpdatePlan(options: BuildUpdatePlanOptions): Promise<UpdatePlan> {
  const gameRoot = resolve(options.gameRoot)
  const baseFiles = options.state?.files ?? {}
  const theirs = new Map<string, SourceFileInfo>()
  for (const [rawPath, info] of options.sourceFiles) {
    const normalized = normalizeRelPath(rawPath)
    if (normalized === undefined || normalized !== rawPath) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `更新源包含不安全的路径：${String(rawPath)}`)
    }
    theirs.set(normalized, info)
  }

  const added: string[] = []
  const updated: string[] = []
  const deleted: string[] = []
  const conflicts: UpdateConflict[] = []
  const protectedSkipped: string[] = []
  let unchangedCount = 0

  const union = [...new Set([...Object.keys(baseFiles), ...theirs.keys()])].sort((a, b) => a.localeCompare(b))
  for (const rel of union) {
    if (isProtectedPath(rel)) {
      protectedSkipped.push(rel)
      continue
    }
    const base = Object.prototype.hasOwnProperty.call(baseFiles, rel) ? baseFiles[rel] : undefined
    const their = theirs.get(rel)
    const localHash = await localSha256(gameRoot, rel)
    const localExists = localHash !== undefined
    const baseHash = base?.sha256?.toLowerCase()
    const theirHash = their?.sha256.toLowerCase()

    if (base !== undefined) {
      if (localExists) {
        if (localHash === baseHash) {
          if (their !== undefined) {
            if (theirHash === baseHash) unchangedCount += 1
            else updated.push(rel)
          } else {
            deleted.push(rel)
          }
        } else if (their !== undefined) {
          if (theirHash === baseHash) unchangedCount += 1 // local modification, upstream untouched: keep
          else if (theirHash === localHash) unchangedCount += 1 // both converged
          else conflicts.push({ path: rel, reason: 'local-modified' })
        } else {
          // local modified, upstream deleted: ask whether to keep or delete
          conflicts.push({ path: rel, reason: 'deleted-upstream' })
        }
      } else if (their !== undefined) {
        if (theirHash === baseHash) unchangedCount += 1 // locally deleted, upstream untouched: respect deletion
        else conflicts.push({ path: rel, reason: 'deleted-locally' })
      } else {
        unchangedCount += 1 // both deleted
      }
      continue
    }

    // No baseline record: first sync / file unknown to base.
    if (!localExists) {
      if (their !== undefined) added.push(rel)
      continue
    }
    if (their === undefined) {
      unchangedCount += 1 // local-only file, leave alone
      continue
    }
    if (localHash === theirHash) unchangedCount += 1
    else conflicts.push({ path: rel, reason: 'local-created' })
  }

  const base: Omit<UpdatePlan, 'planHash'> = {
    gameRoot,
    source: canonicalSourceDescriptor(options.source),
    ...(options.gameVersion !== undefined && options.gameVersion !== '' ? { gameVersion: options.gameVersion } : {}),
    ...(options.currentVersion !== undefined && options.currentVersion !== '' ? { currentVersion: options.currentVersion } : {}),
    generatedAt: (options.now ?? new Date()).toISOString(),
    added,
    updated,
    deleted,
    conflicts,
    protectedSkipped,
    unchangedCount,
    summary: {
      added: added.length,
      updated: updated.length,
      deleted: deleted.length,
      conflicts: conflicts.length,
      unchanged: unchangedCount,
      protectedSkipped: protectedSkipped.length,
    },
  }
  return { ...base, planHash: computePlanHash(base) }
}