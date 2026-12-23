/**
 * Path rules for the workspace-scoped knowledge base.
 *
 * Slugs are ASCII-only and strictly shaped; every file touched inside a base
 * is a single `.md` segment verified to stay inside the base directory.
 *
 * @module dsh-era-harness/domain/kb/paths
 */

import { lstatSync } from 'node:fs'
import { lstat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { isAbsolute, join, resolve } from 'node:path'
import { isInsideRoot } from '../path.ts'
import { KB_ERROR_CODES, KbError } from './types.ts'

/** Harness-owned directory relative to the workspace root. */
export const KB_DIR_SEGMENTS = ['.era-harness', 'knowledge'] as const

/** Default index filename. */
export const KB_DEFAULT_INDEX = 'index.md'

/** Slug shape: lowercase ASCII, digits, underscore, dash; 1–64 chars. */
export const KB_SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** Manifest filename. */
export const KB_MANIFEST_FILE = 'kb.json'

/** Test whether a value is an acceptable knowledge-base slug. */
export function isValidKbSlug(value: unknown): value is string {
  return typeof value === 'string' && KB_SLUG_RE.test(value)
}

/**
 * Validate a single markdown filename: no separators, no leading dot, no `..`
 * segment, must end in `.md`, bounded length.
 */
export function isSafeKbMdFile(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value.length === 0 || value.length > 128) return false
  if (value.startsWith('.') || value.includes('..')) return false
  if (value.includes('/') || value.includes('\\') || value.includes('\0')) return false
  if (!value.toLowerCase().endsWith('.md')) return false
  return true
}

/** Coerce a possibly-untrusted index filename to a safe one (falls back to `index.md`). */
export function safeIndexFile(value: unknown): string {
  return isSafeKbMdFile(value) ? value : KB_DEFAULT_INDEX
}

/** Absolute `.era-harness/knowledge` root for a workspace. */
export function kbRootOf(workspaceRoot: string): string {
  return join(resolve(workspaceRoot), ...KB_DIR_SEGMENTS)
}

function isMissingFsError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Check that `<workspace>/.era-harness` and `<workspace>/.era-harness/knowledge`
 * are either absent or real directories (never symlinks), and that the final
 * root still resolves inside the workspace. Synchronous variant for guards and
 * prompt providers.
 */
export function isKbRootSafeSync(workspaceRoot: string): boolean {
  if (typeof workspaceRoot !== 'string' || workspaceRoot.trim() === '' || !isAbsolute(workspaceRoot)) return false
  const root = resolve(workspaceRoot)
  let current = root
  for (const segment of KB_DIR_SEGMENTS) {
    current = join(current, segment)
    try {
      const info = lstatSync(current)
      if (info.isSymbolicLink() || !info.isDirectory()) return false
    } catch (error) {
      if (isMissingFsError(error)) return isInsideRoot(root, kbRootOf(root))
      return false
    }
  }
  return isInsideRoot(root, kbRootOf(root))
}

/** Asynchronous variant of {@link isKbRootSafeSync} for store operations. */
export async function isKbRootSafe(workspaceRoot: string): Promise<boolean> {
  if (typeof workspaceRoot !== 'string' || workspaceRoot.trim() === '' || !isAbsolute(workspaceRoot)) return false
  const root = resolve(workspaceRoot)
  let current = root
  for (const segment of KB_DIR_SEGMENTS) {
    current = join(current, segment)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || !info.isDirectory()) return false
    } catch (error) {
      if (isMissingFsError(error)) return isInsideRoot(root, kbRootOf(root))
      return false
    }
  }
  return isInsideRoot(root, kbRootOf(root))
}

/** Resolve an existing base directory and enforce slug + containment. */
export function kbDirOf(workspaceRoot: string, slug: string): string {
  if (!isValidKbSlug(slug)) {
    throw new KbError(KB_ERROR_CODES.BAD_SLUG, `知识库 slug 不合法：${String(slug)}（需匹配 ${KB_SLUG_RE.source}）。`)
  }
  const root = kbRootOf(workspaceRoot)
  const dir = join(root, slug)
  if (!isInsideRoot(root, dir)) {
    throw new KbError(KB_ERROR_CODES.BAD_SLUG, `知识库路径越界：${slug}。`)
  }
  return dir
}

/** Format a timestamp-based slug: `kb-YYYYMMDDHHmm-<4 hex>`. */
export function makeKbSlug(now: Date = new Date(), suffix?: string): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
    + `${pad(now.getHours())}${pad(now.getMinutes())}`
  const tail = suffix !== undefined && /^[a-z0-9]{4}$/.test(suffix)
    ? suffix
    : randomBytes(2).toString('hex')
  return `kb-${stamp}-${tail}`
}

/** Validate and resolve an optional workspace root argument. */
export function normalizeWorkspaceArg(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  if (!isAbsolute(trimmed)) {
    throw new KbError(KB_ERROR_CODES.BAD_WORKSPACE, `workspaceRoot 必须是绝对路径：${trimmed}`)
  }
  return resolve(trimmed)
}