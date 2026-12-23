/**
 * Path safety and hashing helpers for the updater.
 *
 * @module dsh-era-harness/domain/update/hash
 */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { isAbsolute, resolve, sep } from 'node:path'
import { isInsideRoot } from '../path.ts'
import { PROTECTED_PREFIXES } from './constants.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'

/** SHA-256 hex digest of a buffer. */
export function sha256Buffer(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

/** SHA-256 hex digest of a file, streamed. */
export async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256')
  await new Promise<void>((resolvePromise, reject) => {
    const stream = createReadStream(path)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolvePromise())
  })
  return hash.digest('hex')
}

/**
 * Normalize a relative path to forward slashes + NFC and reject traversal,
 * absolute paths, drive/UNC prefixes, NUL and dot-only segments. Returns
 * undefined when the path is unsafe.
 */
export function normalizeRelPath(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  let value = input.trim().replace(/\\/g, '/')
  if (value === '' || value.includes('\0')) return undefined
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.startsWith('//')) return undefined
  const segments = value.split('/').filter(segment => segment !== '')
  if (segments.length === 0) return undefined
  const kept: string[] = []
  for (const rawSegment of segments) {
    const segment = rawSegment.trimEnd()
    if (segment === '') continue // collapse repeated/trailing slashes
    if (segment === '.') continue
    if (/^[\s.]*$/.test(segment)) return undefined // '..', '....', '.. .' etc.
    if (/^[A-Za-z]:/.test(segment)) return undefined
    kept.push(segment)
  }
  if (kept.length === 0) return undefined
  const normalized = kept.join('/').normalize('NFC')
  if (normalized.startsWith('/') || normalized.includes('\0')) return undefined
  return normalized
}

/** True when a normalized relative path falls under a protected prefix. */
export function isProtectedPath(relPath: string): boolean {
  const lower = relPath.replace(/\\/g, '/').toLowerCase()
  for (const prefix of PROTECTED_PREFIXES) {
    if (lower === prefix.slice(0, -1) || lower.startsWith(prefix)) return true
  }
  return false
}

/** Join a validated relative path under root and verify lexical + real containment. */
export function safeJoin(root: string, relPath: string): string {
  const normalized = normalizeRelPath(relPath)
  if (normalized === undefined) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `不安全的相对路径：${String(relPath)}`)
  }
  const rootAbs = resolve(root)
  const target = resolve(rootAbs, ...normalized.split('/'))
  if (!isInsideRoot(rootAbs, target)) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `路径越出游戏目录：${normalized}`)
  }
  return target
}

/**
 * Reject targets whose existing components include symlinks, or whose target
 * is a directory. Prevents a symlink inside the game tree from redirecting
 * writes outside it even when realpath-based containment would otherwise pass.
 */
export async function assertSafeTarget(root: string, relPath: string): Promise<string> {
  const target = safeJoin(root, relPath)
  const rootAbs = resolve(root)
  const segments = relPath.split('/')
  let current = rootAbs
  for (let index = 0; index < segments.length; index += 1) {
    current = resolve(current, segments[index]!)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink()) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `路径包含符号链接，拒绝更新：${relPath}`)
      }
      if (index === segments.length - 1 && info.isDirectory()) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `目标是目录而不是文件，拒绝更新：${relPath}`)
      }
    } catch (error) {
      if (error instanceof UpdateError) throw error
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT') break // missing tail is fine
      throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法检查目标路径：${relPath}（${String(error)}）`)
    }
  }
  return target
}

/**
 * Ensure an internal directory under the game root (for example `.era-harness`)
 * exists and that every existing component is a real directory, not a symlink
 * or file. Prevents a symlinked state directory from redirecting writes out of
 * the game root. Creates missing directories recursively.
 */
export async function ensureRealInternalDir(root: string, relDir: string): Promise<string> {
  const normalized = normalizeRelPath(relDir)
  if (normalized === undefined) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `不安全的内部目录：${String(relDir)}`)
  }
  const rootAbs = resolve(root)
  const segments = normalized.split('/')
  let current = rootAbs
  let missing = false
  for (const segment of segments) {
    current = resolve(current, segment)
    if (missing) continue
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `内部目录不是普通目录（可能是符号链接或文件）：${normalized}`)
      }
    } catch (error) {
      if (error instanceof UpdateError) throw error
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code === 'ENOENT') missing = true
      else throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法检查内部目录 ${normalized}：${String(error)}`)
    }
  }
  const dir = resolve(rootAbs, ...segments)
  if (missing) {
    try {
      await mkdir(dir, { recursive: true })
    } catch (error) {
      throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法创建内部目录 ${normalized}：${String(error)}`)
    }
  }
  const finalInfo = await lstat(dir).catch((error: unknown) => {
    throw new UpdateError(UPDATE_ERROR_CODES.IO, `无法检查内部目录 ${normalized}：${String(error)}`)
  })
  if (finalInfo.isSymbolicLink() || !finalInfo.isDirectory()) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `内部目录不是普通目录（可能是符号链接或文件）：${normalized}`)
  }
  return dir
}

/** Read a file as a Buffer, returning undefined when absent. */
export async function readFileIfExists(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return undefined
    throw error
  }
}

/** Ensure a path is absolute or resolve it against a base. */
export function requireAbsolute(path: string, label: string): string {
  if (typeof path !== 'string' || path.trim() === '' || !isAbsolute(path.trim())) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `${label} 必须是绝对路径：${String(path)}`)
  }
  return resolve(path.trim())
}

/** Convert separators to forward slashes; strip any leading root pieces already validated. */
export function toRelPath(root: string, absolute: string): string {
  const rel = absolute.startsWith(root) ? absolute.slice(root.length) : absolute
  return rel.split(sep).join('/').replace(/^\/+/, '')
}