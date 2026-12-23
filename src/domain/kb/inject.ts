/**
 * Prompt-section injection for the workspace-scoped knowledge base.
 *
 * Registered from the era-tools plugin scope, so the section only participates
 * in assemblies for the three Era presets. When no enabled base exists the
 * provider returns an empty string.
 *
 * @module dsh-era-harness/domain/kb/inject
 */

import type { Context } from '@deepseek-ai/cordis'
import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import type { Config } from '../../config.ts'
import { isInsideRoot } from '../path.ts'
import { isKbRootSafeSync, isValidKbSlug, kbRootOf } from './paths.ts'
import { formatKbSection, KB_INJECT_MAX_BYTES, parseKbManifest, type KbIndexEntry } from './store.ts'

/** Stable section name; one plugin owns it. */
export const KB_PROMPT_SECTION_NAME = 'era-harness:kb-index'

/** Prompt order: after TOOLS_SDK (5000), before memory (5300) and deliverables (9000). */
export const KB_PROMPT_ORDER = 5200

function isRealDirectorySync(path: string): boolean {
  try {
    const info = lstatSync(path)
    return info.isDirectory() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

function isRealFileSync(path: string): boolean {
  try {
    const info = lstatSync(path)
    return info.isFile() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

/** Synchronous collector used by the synchronous prompt-section provider. */
export function collectKbIndexEntriesSync(workspaceRoot: string): KbIndexEntry[] {
  if (!isKbRootSafeSync(workspaceRoot)) return []
  const kbRoot = kbRootOf(workspaceRoot)
  let entries
  try {
    entries = readdirSync(kbRoot, { withFileTypes: true })
  } catch {
    return []
  }
  const result: KbIndexEntry[] = []
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of sorted) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    if (!isValidKbSlug(entry.name)) continue
    const dir = join(kbRoot, entry.name)
    if (!isRealDirectorySync(dir) || !isInsideRoot(kbRoot, dir)) continue
    try {
      const manifestPath = join(dir, 'kb.json')
      if (!isRealFileSync(manifestPath)) continue
      const manifest = parseKbManifest(readFileSync(manifestPath, 'utf8'))
      if (!manifest.enabled) continue
      const indexPath = join(dir, manifest.indexFile)
      if (!isInsideRoot(dir, indexPath) || !isRealFileSync(indexPath)) continue
      const index = readFileSync(indexPath, 'utf8')
      if (index.trim() === '') continue
      result.push({ slug: entry.name, name: manifest.name, index })
    } catch {
      // A corrupt base never breaks prompt assembly.
    }
  }
  return result
}

/** Determine the workspace root for a prompt assembly (session cwd, then gameRoot). */
export function resolvePromptWorkspace(context: AssembleContext, config: Config): string | undefined {
  const session = context.session as unknown as { header?: { cwd?: unknown } } | undefined
  const cwd = session?.header?.cwd
  if (typeof cwd === 'string' && cwd.trim() !== '' && isAbsolute(cwd)) return resolve(cwd)
  const configured = config.gameRoot?.trim() ?? ''
  if (configured !== '' && isAbsolute(configured)) return resolve(configured)
  return undefined
}

/** Provider body, exported for tests. */
export function kbSectionText(context: AssembleContext, config: Config): string {
  try {
    const workspace = resolvePromptWorkspace(context, config)
    if (workspace === undefined) return ''
    return formatKbSection(collectKbIndexEntriesSync(workspace), KB_INJECT_MAX_BYTES)
  } catch {
    return ''
  }
}

/**
 * Register the knowledge-base index section on the calling scope. Tolerates a
 * host context without `systemPrompt` (unit tests / older hosts).
 */
export function registerKbPromptSection(ctx: Context, config: Config): void {
  const service = (ctx as unknown as { systemPrompt?: { section?: (section: unknown) => unknown } }).systemPrompt
  if (service === undefined || typeof service.section !== 'function') return
  try {
    service.section({
      name: KB_PROMPT_SECTION_NAME,
      order: KB_PROMPT_ORDER,
      interpolate: false,
      text: (context: AssembleContext) => kbSectionText(context, config),
    })
  } catch {
    // Service shape changed or a duplicate name exists: skip without breaking tools.
  }
}