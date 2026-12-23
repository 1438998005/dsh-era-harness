/**
 * Error codes for the one-click eraTW updater.
 *
 * @module dsh-era-harness/domain/update/errors
 */

export const UPDATE_ERROR_CODES = {
  NO_ROOT: 'ERA_UPDATE_NO_ROOT',
  BAD_SOURCE: 'ERA_UPDATE_BAD_SOURCE',
  BAD_PATH: 'ERA_UPDATE_BAD_PATH',
  BAD_STATE: 'ERA_UPDATE_BAD_STATE',
  BAD_BACKUP: 'ERA_UPDATE_BAD_BACKUP',
  LOCKED: 'ERA_UPDATE_LOCKED',
  STALE_PLAN: 'ERA_UPDATE_STALE_PLAN',
  NEEDS_RESOLUTION: 'ERA_UPDATE_NEEDS_RESOLUTION',
  NO_BACKUP: 'ERA_UPDATE_NO_BACKUP',
  GITGUD: 'ERA_UPDATE_GITGUD',
  TAR: 'ERA_UPDATE_TAR',
  LIMIT: 'ERA_UPDATE_LIMIT',
  IO: 'ERA_UPDATE_IO',
} as const

/** Typed updater error with an optional machine-readable detail payload. */
export class UpdateError extends Error {
  readonly code: string
  readonly details?: Record<string, unknown>

  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'UpdateError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}