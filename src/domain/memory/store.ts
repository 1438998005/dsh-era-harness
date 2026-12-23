/**
 * File-backed global memory store: atomic write, corrupt-file backup, and
 * pure item operations with hard item/count limits.
 *
 * @module dsh-era-harness/domain/memory/store
 */

import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { itemCharCount, MAX_ITEMS, MAX_ITEM_CHARS, MEMORY_VERSION } from './limits.ts'
import { MEMORY_ERROR_CODES, MemoryError, type MemoryFile, type MemoryItem } from './types.ts'

/** Resolve DSH_HOME: env override, otherwise `~/.dsh`. */
export function defaultDshHome(): string {
  const fromEnv = process.env.DSH_HOME?.trim() ?? ''
  return fromEnv !== '' ? fromEnv : join(homedir(), '.dsh')
}

/** Directory holding plugin machine-level state. */
export function memoryDirOf(dshHome: string = defaultDshHome()): string {
  return join(dshHome, 'era-harness')
}

/** Absolute path of `global-memory.json`. */
export function memoryFilePathOf(dshHome: string = defaultDshHome()): string {
  return join(memoryDirOf(dshHome), 'global-memory.json')
}

/** Fresh empty memory file. */
export function emptyMemory(nowIso: string): MemoryFile {
  return { version: MEMORY_VERSION, enabled: true, updatedAt: nowIso, items: [] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parse a memory file. Returns undefined for corrupt/unusable JSON or schema;
 * unknown fields are ignored, overlong texts are clipped to the code-point cap.
 */
export function parseMemoryFile(raw: string, nowIso: string): MemoryFile | undefined {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (!isRecord(data)) return undefined
  if (data.version !== MEMORY_VERSION) return undefined
  const enabled = data.enabled !== false
  const updatedAt = typeof data.updatedAt === 'string' && data.updatedAt.trim() !== '' ? data.updatedAt : nowIso
  const rawItems = Array.isArray(data.items) ? data.items : []
  const items: MemoryItem[] = []
  const seen = new Set<string>()
  for (const entry of rawItems) {
    if (!isRecord(entry)) continue
    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    const rawText = typeof entry.text === 'string' ? entry.text.trim() : ''
    if (id === '' || rawText === '' || seen.has(id)) continue
    seen.add(id)
    const chars = Array.from(rawText)
    const text = chars.length > MAX_ITEM_CHARS ? chars.slice(0, MAX_ITEM_CHARS).join('') : rawText
    const createdAt = typeof entry.createdAt === 'string' && entry.createdAt.trim() !== '' ? entry.createdAt : nowIso
    const itemUpdatedAt = typeof entry.updatedAt === 'string' && entry.updatedAt.trim() !== '' ? entry.updatedAt : createdAt
    items.push({ id, text, createdAt, updatedAt: itemUpdatedAt })
  }
  return { version: MEMORY_VERSION, enabled, updatedAt, items: items.slice(0, MAX_ITEMS) }
}

/** Validate and normalize user-supplied memory text. */
export function validateMemoryText(text: unknown): string {
  if (typeof text !== 'string') throw new MemoryError(MEMORY_ERROR_CODES.EMPTY, '记忆内容不能为空。')
  const trimmed = text.trim()
  if (trimmed === '') throw new MemoryError(MEMORY_ERROR_CODES.EMPTY, '记忆内容不能为空。')
  const count = itemCharCount(trimmed)
  if (count > MAX_ITEM_CHARS) {
    throw new MemoryError(
      MEMORY_ERROR_CODES.TOO_LONG,
      `单条记忆最多 ${MAX_ITEM_CHARS} 个字符（当前 ${count} 个），请精简后再记。`,
    )
  }
  return trimmed
}

function corruptBackupPath(filePath: string, stamp: number): string {
  return `${filePath}.corrupt-${stamp}`
}

/** Atomic JSON write for a memory file. */
export async function writeMemoryFile(filePath: string, file: MemoryFile): Promise<void> {
  const dir = dirname(filePath)
  const tmp = join(dir, `.tmp-${process.pid}-${randomBytes(4).toString('hex')}`)
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(tmp, `${JSON.stringify(file, null, 2)}\n`, 'utf8')
    await rename(tmp, filePath)
  } catch (error) {
    await unlink(tmp).catch(() => undefined)
    throw new MemoryError(MEMORY_ERROR_CODES.IO, `写入全局记忆失败：${String(error)}`)
  }
}

/** Read a memory file asynchronously; corrupt files are backed up and replaced by empty memory. */
export async function readMemoryFile(
  filePath: string,
  nowIso: string,
  backupStamp: number = Date.now(),
): Promise<MemoryFile> {
  let raw: string
  try {
    raw = await readFile(filePath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return emptyMemory(nowIso)
    throw new MemoryError(MEMORY_ERROR_CODES.IO, `读取全局记忆失败：${String(error)}`)
  }
  const parsed = parseMemoryFile(raw, nowIso)
  if (parsed !== undefined) return parsed
  try {
    await rename(filePath, corruptBackupPath(filePath, backupStamp))
  } catch {
    // best-effort backup; never lose the original path silently if rename fails
  }
  return emptyMemory(nowIso)
}

/** Synchronous read used by the prompt-section provider. */
export function readMemoryFileSync(
  filePath: string,
  nowIso: string,
  backupStamp: number = Date.now(),
): MemoryFile {
  if (!existsSync(filePath)) return emptyMemory(nowIso)
  let raw: string
  try {
    raw = readFileSync(filePath, 'utf8')
  } catch {
    return emptyMemory(nowIso)
  }
  const parsed = parseMemoryFile(raw, nowIso)
  if (parsed !== undefined) return parsed
  try {
    renameSync(filePath, corruptBackupPath(filePath, backupStamp))
  } catch {
    // ignore backup failure
  }
  return emptyMemory(nowIso)
}

export interface MemoryMutationResult {
  file: MemoryFile
  item: MemoryItem
  created?: boolean
}

/** Add one item; identical text is idempotent; full memory refuses silently dropping old items. */
export function addMemoryItem(file: MemoryFile, text: string, nowIso: string, makeId: () => string): MemoryMutationResult {
  const normalized = validateMemoryText(text)
  const existing = file.items.find(item => item.text === normalized)
  if (existing !== undefined) return { file, item: existing, created: false }
  if (file.items.length >= MAX_ITEMS) {
    throw new MemoryError(
      MEMORY_ERROR_CODES.LIMIT,
      `全局记忆已满（最多 ${MAX_ITEMS} 条），请先删掉一条再添加。`,
    )
  }
  const item: MemoryItem = { id: makeId(), text: normalized, createdAt: nowIso, updatedAt: nowIso }
  return { file: { ...file, items: [...file.items, item] }, item, created: true }
}

/** Update one item's text; rejects duplicates of another item. */
export function updateMemoryItem(file: MemoryFile, id: string, text: string, nowIso: string): MemoryMutationResult {
  const normalized = validateMemoryText(text)
  const index = file.items.findIndex(item => item.id === id)
  if (index < 0) throw new MemoryError(MEMORY_ERROR_CODES.NOT_FOUND, `没有 id 为「${id}」的记忆条目。`)
  const duplicate = file.items.find(item => item.id !== id && item.text === normalized)
  if (duplicate !== undefined) {
    throw new MemoryError(MEMORY_ERROR_CODES.DUPLICATE, `已有一条相同的记忆（${duplicate.id}），没有重复添加。`)
  }
  const current = file.items[index]!
  const updated: MemoryItem = { ...current, text: normalized, updatedAt: nowIso }
  const items = [...file.items]
  items[index] = updated
  return { file: { ...file, items }, item: updated }
}

/** Remove one item by id. */
export function removeMemoryItem(file: MemoryFile, id: string, _nowIso: string): MemoryMutationResult {
  const index = file.items.findIndex(item => item.id === id)
  if (index < 0) throw new MemoryError(MEMORY_ERROR_CODES.NOT_FOUND, `没有 id 为「${id}」的记忆条目。`)
  const removed = file.items[index]!
  return { file: { ...file, items: file.items.filter(item => item.id !== id) }, item: removed }
}

/** Stateful store bound to one `global-memory.json` path. */
export class MemoryStore {
  readonly dshHome: string
  readonly filePath: string
  private readonly now: () => Date
  private readonly backupStamp: () => number
  private counter = 0

  constructor(options: { dshHome?: string; now?: () => Date; backupStamp?: () => number } = {}) {
    this.dshHome = options.dshHome ?? defaultDshHome()
    this.filePath = memoryFilePathOf(this.dshHome)
    this.now = options.now ?? (() => new Date())
    this.backupStamp = options.backupStamp ?? (() => Date.now())
  }

  private nowIso(): string {
    return this.now().toISOString()
  }

  private makeId(existing: readonly MemoryItem[]): string {
    const base = `m-${this.now().getTime().toString(36)}`
    const taken = new Set(existing.map(item => item.id))
    for (;;) {
      const candidate = `${base}-${(this.counter++).toString(36)}`
      if (!taken.has(candidate)) return candidate
    }
  }

  async load(): Promise<MemoryFile> {
    return readMemoryFile(this.filePath, this.nowIso(), this.backupStamp())
  }

  loadSync(): MemoryFile {
    return readMemoryFileSync(this.filePath, this.nowIso(), this.backupStamp())
  }

  async save(file: MemoryFile): Promise<void> {
    await writeMemoryFile(this.filePath, file)
  }

  async add(text: string): Promise<MemoryMutationResult> {
    const nowIso = this.nowIso()
    const file = await this.load()
    const result = addMemoryItem(file, text, nowIso, () => this.makeId(file.items))
    if (result.created === true) {
      const next = { ...result.file, updatedAt: nowIso }
      await this.save(next)
      return { ...result, file: next }
    }
    return result
  }

  async update(id: string, text: string): Promise<MemoryMutationResult> {
    const nowIso = this.nowIso()
    const file = await this.load()
    const result = updateMemoryItem(file, id, text, nowIso)
    const next = { ...result.file, updatedAt: nowIso }
    await this.save(next)
    return { ...result, file: next }
  }

  async remove(id: string): Promise<MemoryMutationResult> {
    const nowIso = this.nowIso()
    const file = await this.load()
    const result = removeMemoryItem(file, id, nowIso)
    const next = { ...result.file, updatedAt: nowIso }
    await this.save(next)
    return { ...result, file: next }
  }
}

/** Synchronous atomic write kept tiny for tests that set up fixtures. */
export function writeMemoryFileSync(filePath: string, file: MemoryFile): void {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify(file, null, 2)}\n`, 'utf8')
}