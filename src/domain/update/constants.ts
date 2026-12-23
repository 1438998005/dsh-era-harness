/**
 * Fixed updater constants. The upstream project/branch live here and in
 * `update-state.json` only; user-facing tool text never requires knowing them.
 *
 * @module dsh-era-harness/domain/update/constants
 */

/** GitGud host and project path (GitLab API v4 / archive endpoint). */
export const UPSTREAM_HOST = 'https://gitgud.io'
export const UPSTREAM_PROJECT = 'era-games-zh/touhou/eratw-sub-modding'
export const UPSTREAM_BRANCH = 'develop'
export const UPSTREAM_URL = `${UPSTREAM_HOST}/${UPSTREAM_PROJECT}`

/** State/backup layout inside the game root. */
export const HARNESS_DIR = '.era-harness'
export const UPDATE_STATE_FILE = '.era-harness/update-state.json'
export const UPDATE_LOCK_FILE = '.era-harness/update.lock'
export const BACKUP_ROOT_NAME = '_备份'
export const BACKUP_PREFIX = 'update_backup_'

/** Current state schema and canonicalization rule version. */
export const STATE_SCHEMA_VERSION = 2 as const
export const STATE_CANON_VERSION = 1 as const

/**
 * Paths the updater never writes or deletes. Lowercased prefix match against
 * normalized forward-slash relative paths. Verified against old-era knowledge
 * 13 (`PROTECTED_PREFIXES` = .era-harness/, _备份/, sav/, debug/); `.git/` is
 * added so a packager's metadata is never touched either.
 */
export const PROTECTED_PREFIXES = ['.era-harness/', '_备份/', 'sav/', 'debug/', '.git/'] as const

/** Directory names skipped while hashing local files / listing a local source. */
export const EXCLUDED_DIR_NAMES = [
  'sav',
  'debug',
  '_备份',
  '.era-harness',
  '.git',
  'node_modules',
  '__pycache__',
  'system volume information',
  '$recycle.bin',
] as const

/** Safety limits (avoid runaway sources / accidental massive plans). */
export const MAX_UPDATE_FILES = 50000
export const MAX_FILE_BYTES = 200 * 1024 * 1024
export const MAX_TOTAL_BYTES = 6 * 1024 * 1024 * 1024
export const MAX_TAR_META_BYTES = 1024 * 1024

/** GitLab API per-page size (kept for paginated helpers / future incremental checks). */
export const GITLAB_PER_PAGE = 100