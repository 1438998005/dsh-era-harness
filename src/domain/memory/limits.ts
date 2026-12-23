/**
 * Hard limits for global memory. Exported as constants so tests and docs share
 * one source of truth.
 *
 * @module dsh-era-harness/domain/memory/limits
 */

/** Maximum number of remembered items; adding beyond this is refused (no silent eviction). */
export const MAX_ITEMS = 50

/** Maximum Unicode code points per item text. */
export const MAX_ITEM_CHARS = 200

/** Maximum UTF-8 bytes injected into the system prompt. */
export const INJECT_MAX_BYTES = 4096

/** On-disk format version. */
export const MEMORY_VERSION = 1 as const

/** Count text length in Unicode code points (not UTF-16 units). */
export function itemCharCount(text: string): number {
  return Array.from(text).length
}