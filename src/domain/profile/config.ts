/**
 * `emuera.config` parsing.
 *
 * Ported from `era-harness-core/src/profile/config.ts`.
 *
 * @module dsh-era-harness/domain/profile/config
 */

import type { EmueraConfig } from './types.ts'

/**
 * Parse `emuera.config` (`KEY:VALUE` lines, `;`/`#` comments, blank lines ignored).
 * @param text - decoded file text.
 * @returns entries in file order plus an upper-cased lookup table.
 */
export function parseEmueraConfig(text: string): EmueraConfig {
  const entries: Array<{ key: string; value: string }> = []
  const lookup: Record<string, string> = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith(';') || line.startsWith('#')) continue
    const idx = line.indexOf(':')
    if (idx < 0) continue
    const key = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (key === '') continue
    entries.push({ key, value })
    lookup[key.toUpperCase()] = value
  }
  return { entries, lookup }
}

/**
 * Read one config value.
 * @param config - parsed config or null.
 * @param key - key, matched case-insensitively.
 * @returns the raw value when present.
 */
export function configGet(config: EmueraConfig | null, key: string): string | undefined {
  return config ? config.lookup[key.toUpperCase()] : undefined
}

/**
 * Read one YES/NO config flag.
 * @param config - parsed config or null.
 * @param key - key, matched case-insensitively.
 * @returns true for YES, false for NO, undefined otherwise.
 */
export function configGetBoolean(config: EmueraConfig | null, key: string): boolean | undefined {
  const v = configGet(config, key)
  if (v === undefined) return undefined
  const u = v.toUpperCase()
  if (u === 'YES') return true
  if (u === 'NO') return false
  return undefined
}

/**
 * Read one numeric config value.
 * @param config - parsed config or null.
 * @param key - key, matched case-insensitively.
 * @returns the number, or undefined when absent or not numeric.
 */
export function configGetNumber(config: EmueraConfig | null, key: string): number | undefined {
  const v = configGet(config, key)
  if (v === undefined || v === '' || !/^-?[\d.]+$/.test(v)) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}
