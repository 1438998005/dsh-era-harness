/**
 * Shared types for the one-click eraTW updater (trimmed dsh version).
 *
 * @module dsh-era-harness/domain/update/types
 */

/** Where the upstream snapshot comes from. */
export type UpdateSourceKind = 'gitgud' | 'dir' | 'tar'

export interface UpdateSourceDescriptor {
  kind: UpdateSourceKind
  /** Human-readable base URL for gitgud sources. */
  url?: string
  branch?: string
  /** Local directory or `.tar.gz` path for offline sources. */
  path?: string
}

/** One file in the upstream snapshot. */
export interface SourceFileInfo {
  path: string
  size: number
  sha256: string
}

/** Per-file baseline record persisted in `update-state.json`. */
export interface UpdateFileRecord {
  size: number
  sha256: string
}

/** `schemaVersion: 2` baseline state at `<gameRoot>/.era-harness/update-state.json`. */
export interface UpdateStateV2 {
  schemaVersion: 2
  canonVersion: 1
  source: UpdateSourceDescriptor
  gameVersion?: string
  appliedAt: string
  files: Record<string, UpdateFileRecord>
  /** Relative backup path from the last successful apply (optional extension). */
  lastBackup?: string
}

export type UpdateConflictReason = 'local-modified' | 'deleted-locally' | 'local-created' | 'deleted-upstream'

export interface UpdateConflict {
  path: string
  reason: UpdateConflictReason
}

export interface UpdatePlanSummary {
  added: number
  updated: number
  deleted: number
  conflicts: number
  unchanged: number
  protectedSkipped: number
}

/** Three-way comparison result between base, local disk and upstream snapshot. */
export interface UpdatePlan {
  gameRoot: string
  source: UpdateSourceDescriptor
  gameVersion?: string
  currentVersion?: string
  generatedAt: string
  planHash: string
  added: string[]
  updated: string[]
  deleted: string[]
  conflicts: UpdateConflict[]
  protectedSkipped: string[]
  unchangedCount: number
  summary: UpdatePlanSummary
}

/** Conflict resolution chosen by the user/model for one path. */
export type ConflictResolution = 'mine' | 'theirs'

/** Result of applying a plan. */
export interface UpdateApplyReport {
  applied: boolean
  dryRun?: boolean
  plan: UpdatePlan
  backupDir?: string
  backupRelative?: string
  written: number
  deleted: number
  conflictsResolved: number
  state?: UpdateStateV2
  message: string
}

/** Backup manifest written to `_备份/update_backup_.../manifest.json`. */
export interface BackupAction {
  path: string
  action: 'write' | 'delete'
  existedBefore: boolean
  oldSha256?: string
  newSha256?: string
}

export interface BackupManifest {
  schemaVersion: 1
  createdAt: string
  gameRoot: string
  source: UpdateSourceDescriptor
  branch: string
  gameVersion?: string
  currentVersion?: string
  actions: BackupAction[]
}

/** Result of rolling back a backup. */
export interface UpdateRollbackReport {
  rolledBack: boolean
  dryRun?: boolean
  backupDir: string
  backupRelative: string
  restored: number
  removed: number
  stateRestored: 'previous' | 'removed' | 'unchanged'
  message: string
}