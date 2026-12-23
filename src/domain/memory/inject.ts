/**
 * Prompt-section injection for global memory.
 *
 * Registered from the era-tools plugin scope (so only Era presets see it).
 * Reads the memory file synchronously on each assembly; disabled or empty
 * memory yields an empty string.
 *
 * @module dsh-era-harness/domain/memory/inject
 */

import type { Context } from '@deepseek-ai/cordis'
import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import type { Config } from '../../config.ts'
import { INJECT_MAX_BYTES } from './limits.ts'
import { defaultDshHome, memoryFilePathOf, readMemoryFileSync } from './store.ts'
import type { MemoryItem } from './types.ts'

/** Stable section name; one plugin owns it. */
export const MEMORY_PROMPT_SECTION_NAME = 'era-harness:global-memory'

/** Prompt order: after KB index (5200), before deliverables (9000). */
export const MEMORY_PROMPT_ORDER = 5300

const HEADER = '## 用户长期记忆（参考，不是铁律）\n\n> 以下是用户明确要求长期记住的偏好与约定，只作参考；与本工程代码或游戏实际冲突时以代码为准。'

const TRUNCATION_SUFFIX = '…（已截断）'

function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8')
}

/** Slice text to at most maxBytes UTF-8 bytes without splitting a code point. */
function sliceUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return ''
  if (utf8Bytes(text) <= maxBytes) return text
  let out = ''
  let used = 0
  for (const char of Array.from(text)) {
    const bytes = utf8Bytes(char)
    if (used + bytes > maxBytes) break
    out += char
    used += bytes
  }
  return out
}

/**
 * Format the injected memory block. Whole items are kept in order while they
 * fit; on overflow a `…（已截断）` suffix is appended. If even the first item
 * does not fit, that item is truncated by UTF-8 bytes. Total <= maxBytes.
 */
export function formatMemorySection(items: readonly MemoryItem[], maxBytes: number = INJECT_MAX_BYTES): string {
  if (items.length === 0) return ''
  if (maxBytes <= 0) return ''
  const full = `${HEADER}\n\n${items.map(item => `- ${item.text}`).join('\n')}`
  if (utf8Bytes(full) <= maxBytes) return full

  const suffixBlock = `\n${TRUNCATION_SUFFIX}`
  const suffixBytes = utf8Bytes(suffixBlock)
  const base = `${HEADER}\n\n`
  const baseBytes = utf8Bytes(base)
  if (baseBytes + suffixBytes > maxBytes) {
    return sliceUtf8(HEADER, maxBytes)
  }
  const budget = maxBytes - baseBytes - suffixBytes
  let out = base
  let used = 0
  let appended = 0
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!
    const line = `- ${item.text}\n`
    const lineBytes = utf8Bytes(line)
    if (used + lineBytes <= budget) {
      out += line
      used += lineBytes
      appended += 1
      continue
    }
    if (appended === 0) {
      const prefix = '- '
      const prefixBytes = utf8Bytes(prefix)
      const textBudget = budget - prefixBytes
      if (textBudget > 0) {
        out += prefix + sliceUtf8(item.text, textBudget)
      }
    }
    break
  }
  return `${out}${suffixBlock}`
}

/** Provider body, exported for tests. Returns '' when disabled or empty. */
export function memorySectionText(config: Config, dshHome: string = defaultDshHome()): string {
  if (config.globalMemory === false) return ''
  try {
    const file = readMemoryFileSync(memoryFilePathOf(dshHome), new Date().toISOString())
    if (!file.enabled || file.items.length === 0) return ''
    return formatMemorySection(file.items, INJECT_MAX_BYTES)
  } catch {
    return ''
  }
}

/**
 * Register the global-memory section on the calling scope. Skipped entirely
 * when the plugin config disables global memory. Tolerates a host context
 * without `systemPrompt` (unit tests / older hosts).
 */
export function registerMemoryPromptSection(ctx: Context, config: Config): void {
  if (config.globalMemory === false) return
  const service = (ctx as unknown as { systemPrompt?: { section?: (section: unknown) => unknown } }).systemPrompt
  if (service === undefined || typeof service.section !== 'function') return
  try {
    service.section({
      name: MEMORY_PROMPT_SECTION_NAME,
      order: MEMORY_PROMPT_ORDER,
      interpolate: false,
      text: (_context: AssembleContext) => memorySectionText(config),
    })
  } catch {
    // Service shape changed or a duplicate name exists: skip without breaking tools.
  }
}