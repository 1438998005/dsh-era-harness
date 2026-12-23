/**
 * Types for the machine-level global memory (user preferences remembered
 * across workspaces). Stored at `<DSH_HOME>/era-harness/global-memory.json`.
 *
 * @module dsh-era-harness/domain/memory/types
 */

/** One remembered entry. */
export interface MemoryItem {
  id: string
  text: string
  createdAt: string
  updatedAt: string
}

/** On-disk memory file. */
export interface MemoryFile {
  version: 1
  enabled: boolean
  updatedAt: string
  items: MemoryItem[]
}

/** Stable error codes surfaced by the memory tool. */
export const MEMORY_ERROR_CODES = {
  DISABLED: 'ERA_MEMORY_DISABLED',
  EMPTY: 'ERA_MEMORY_EMPTY',
  TOO_LONG: 'ERA_MEMORY_TOO_LONG',
  LIMIT: 'ERA_MEMORY_LIMIT',
  NOT_FOUND: 'ERA_MEMORY_NOT_FOUND',
  DUPLICATE: 'ERA_MEMORY_DUPLICATE',
  BAD_ACTION: 'ERA_MEMORY_BAD_ACTION',
  IO: 'ERA_MEMORY_IO',
} as const

/** Typed memory domain error. */
export class MemoryError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'MemoryError'
    this.code = code
  }
}