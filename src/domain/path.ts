/**
 * Shared path containment checks.
 *
 * A lexical `path.relative` check is not enough for a write/read boundary:
 * a symlink or junction inside the project can point somewhere else entirely,
 * and `resolve()` alone would happily follow it. Resolve the real path of the
 * target (or its nearest existing ancestor, for a file that does not exist yet)
 * before comparing, while keeping the cheap lexical fallback for an
 * inaccessible path.
 *
 * @module dsh-era-harness/domain/path
 */

import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/**
 * Resolve a path through every symlink/junction that already exists. A missing
 * tail is appended to the real path of its nearest existing ancestor, so
 * containment checks also cover files that are about to be created.
 *
 * @param path - absolute or relative path.
 * @returns an absolute, symlink-resolved path, or null when an existing
 *   component cannot be inspected (permission/link loop, rather than absence).
 */
function resolveThroughExistingAncestor(path: string): string | null {
  let current = resolve(path)
  const missing: string[] = []
  for (;;) {
    try {
      const real = realpathSync(current)
      return missing.length === 0 ? real : join(real, ...missing)
    } catch (error) {
      // Only a genuinely missing component makes the lexical tail safe. A
      // permission error or a symlink loop must not silently downgrade the
      // boundary check to a lexical comparison.
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return null
      const parent = dirname(current)
      if (parent === current) return resolve(path)
      missing.unshift(basename(current))
      current = parent
    }
  }
}

/**
 * Test whether `child` is the same as, or below, `root` after resolving
 * symlinks on both sides.
 *
 * @param root - project root; relative roots are resolved against the process cwd.
 * @param child - candidate path; relative children are rejected.
 * @returns true only for the root itself and real descendants.
 */
export function isInsideRoot(root: string, child: string): boolean {
  if (root === '' || !isAbsolute(child)) return false
  const realRoot = resolveThroughExistingAncestor(root)
  const realChild = resolveThroughExistingAncestor(child)
  if (realRoot === null || realChild === null) return false
  const rel = relative(realRoot, realChild)
  if (rel === '') return true
  if (isAbsolute(rel)) return false
  return rel !== '..' && !rel.startsWith(`..${sep}`)
}
