/**
 * Disk operations for the workspace-scoped knowledge base: list, read, scaffold
 * and build the 4 KB prompt section.
 *
 * All writes are atomic (tmp + rename) and never follow a symlink inside a
 * knowledge-base directory.
 *
 * @module dsh-era-harness/domain/kb/store
 */

import { randomBytes } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isInsideRoot } from '../path.ts'
import {
  isKbRootSafe,
  isSafeKbMdFile,
  isValidKbSlug,
  KB_DEFAULT_INDEX,
  KB_MANIFEST_FILE,
  kbDirOf,
  kbRootOf,
  makeKbSlug,
  safeIndexFile,
} from './paths.ts'
import {
  KB_ERROR_CODES,
  KbError,
  type KbListItem,
  type KbManifest,
  type KbReadResult,
  type KbScaffoldResult,
  type KbShard,
} from './types.ts'

/** Default total byte cap for the injected index section. */
export const KB_INJECT_MAX_BYTES = 4096

/** Maximum shard size accepted by `era_kb_read` unless overridden. */
export const KB_READ_MAX_BYTES = 4 * 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parse a `kb.json` payload. Throws `KbError(CORRUPT)` on unusable input;
 * unknown fields are ignored, invalid shard entries are dropped.
 */
export function parseKbManifest(raw: string): KbManifest {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new KbError(KB_ERROR_CODES.CORRUPT, 'kb.json 不是合法 JSON。')
  }
  if (!isRecord(data)) throw new KbError(KB_ERROR_CODES.CORRUPT, 'kb.json 顶层必须是对象。')
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  if (name === '') throw new KbError(KB_ERROR_CODES.CORRUPT, 'kb.json 缺少非空的 name。')

  const shards: KbShard[] = []
  if (Array.isArray(data.shards)) {
    for (const entry of data.shards) {
      if (!isRecord(entry) || !isSafeKbMdFile(entry.file)) continue
      const shard: KbShard = { file: entry.file }
      if (typeof entry.title === 'string' && entry.title.trim() !== '') shard.title = entry.title.trim()
      shards.push(shard)
    }
  }
  const manifest: KbManifest = {
    name,
    indexFile: safeIndexFile(data.indexFile ?? data.index),
    shards,
    enabled: data.enabled !== false,
  }
  if (typeof data.gameVersion === 'string' && data.gameVersion.trim() !== '') manifest.gameVersion = data.gameVersion.trim()
  if (typeof data.updatedAt === 'string' && data.updatedAt.trim() !== '') manifest.updatedAt = data.updatedAt.trim()
  return manifest
}

/** Write text atomically via a same-directory temp file and rename. */
export async function atomicWriteText(filePath: string, text: string): Promise<void> {
  const dir = dirname(filePath)
  const tmp = join(dir, `.tmp-${process.pid}-${randomBytes(4).toString('hex')}`)
  try {
    await writeFile(tmp, text, 'utf8')
    await rename(tmp, filePath)
  } catch (error) {
    await unlink(tmp).catch(() => undefined)
    throw error
  }
}

async function isRealDirectory(path: string): Promise<boolean> {
  try {
    const info = await lstat(path)
    return info.isDirectory() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

async function isRealFile(path: string): Promise<boolean> {
  try {
    const info = await lstat(path)
    return info.isFile() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code
}

async function loadManifest(kbDir: string): Promise<KbManifest> {
  const manifestPath = join(kbDir, KB_MANIFEST_FILE)
  if (!(await isRealFile(manifestPath))) {
    throw new KbError(KB_ERROR_CODES.CORRUPT, '缺少 kb.json（或不是普通文件）。')
  }
  let raw: string
  try {
    raw = await readFile(manifestPath, 'utf8')
  } catch (error) {
    throw new KbError(KB_ERROR_CODES.IO, `读取 kb.json 失败：${String(error)}`)
  }
  return parseKbManifest(raw)
}

async function listBaseDirs(kbRoot: string): Promise<Array<{ slug: string; dir: string }>> {
  let entries
  try {
    entries = await readdir(kbRoot, { withFileTypes: true })
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return []
    throw new KbError(KB_ERROR_CODES.IO, `读取知识库目录失败：${String(error)}`)
  }
  const result: Array<{ slug: string; dir: string }> = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue
    if (!isValidKbSlug(entry.name)) continue
    const dir = join(kbRoot, entry.name)
    if (!(await isRealDirectory(dir))) continue
    result.push({ slug: entry.name, dir })
  }
  result.sort((a, b) => a.slug.localeCompare(b.slug))
  return result
}

async function assertSafeKbRoot(workspaceRoot: string): Promise<string> {
  if (!(await isKbRootSafe(workspaceRoot))) {
    throw new KbError(
      KB_ERROR_CODES.BAD_WORKSPACE,
      '工作区下的 .era-harness 或 knowledge 不是普通目录（可能是符号链接或文件），拒绝访问知识库。',
    )
  }
  return kbRootOf(workspaceRoot)
}

/**
 * List all knowledge bases under a workspace root. Corrupt bases are reported
 * with an `error` field instead of throwing.
 */
export async function listKbs(workspaceRoot: string): Promise<{ kbRoot: string; items: KbListItem[] }> {
  const kbRoot = await assertSafeKbRoot(workspaceRoot)
  const dirs = await listBaseDirs(kbRoot)
  const items: KbListItem[] = []
  for (const { slug, dir } of dirs) {
    try {
      const manifest = await loadManifest(dir)
      let indexBytes = 0
      const indexPath = join(dir, manifest.indexFile)
      if (isInsideRoot(dir, indexPath) && await isRealFile(indexPath)) {
        try {
          indexBytes = (await stat(indexPath)).size
        } catch {
          indexBytes = 0
        }
      }
      const item: KbListItem = {
        slug,
        name: manifest.name,
        enabled: manifest.enabled,
        shards: manifest.shards.map(shard => shard.file),
        indexBytes,
      }
      if (manifest.updatedAt !== undefined) item.updatedAt = manifest.updatedAt
      if (manifest.gameVersion !== undefined) item.gameVersion = manifest.gameVersion
      items.push(item)
    } catch (error) {
      items.push({
        slug,
        name: slug,
        enabled: false,
        shards: [],
        indexBytes: 0,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return { kbRoot, items }
}

/** Find one knowledge base by slug first, then by exact manifest name. */
export async function findKb(
  workspaceRoot: string,
  identifier: string,
): Promise<{ slug: string; dir: string; manifest: KbManifest }> {
  const key = identifier.trim()
  if (key === '') throw new KbError(KB_ERROR_CODES.NOT_FOUND, '需要提供知识库的 slug 或名称。')
  const kbRoot = await assertSafeKbRoot(workspaceRoot)
  const dirs = await listBaseDirs(kbRoot)
  if (isValidKbSlug(key)) {
    const bySlug = dirs.find(entry => entry.slug === key)
    if (bySlug !== undefined) {
      return { slug: bySlug.slug, dir: bySlug.dir, manifest: await loadManifest(bySlug.dir) }
    }
  }
  for (const entry of dirs) {
    let manifest: KbManifest
    try {
      manifest = await loadManifest(entry.dir)
    } catch {
      continue
    }
    if (manifest.name === key) return { slug: entry.slug, dir: entry.dir, manifest }
  }
  const known = dirs.map(entry => entry.slug).join('、')
  throw new KbError(
    KB_ERROR_CODES.NOT_FOUND,
    `找不到知识库「${key}」。${known === '' ? '当前工作区还没有专属知识库。' : `已有：${known}`}`,
  )
}

/** Read a lines slice of an index or shard file. */
export async function readKb(
  workspaceRoot: string,
  identifier: string,
  options: { file?: string; startLine?: number; lineCount?: number; maxBytes?: number } = {},
): Promise<KbReadResult> {
  const { slug, dir, manifest } = await findKb(workspaceRoot, identifier)
  const file = options.file !== undefined && options.file.trim() !== '' ? options.file.trim() : manifest.indexFile
  if (!isSafeKbMdFile(file)) {
    throw new KbError(KB_ERROR_CODES.BAD_FILE, `文件名不合法：${file}（只允许知识库目录内的单个 .md 文件名）。`)
  }
  const target = join(dir, file)
  if (!isInsideRoot(dir, target)) {
    throw new KbError(KB_ERROR_CODES.BAD_FILE, `文件越界：${file}。`)
  }
  let info
  try {
    info = await lstat(target)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      throw new KbError(KB_ERROR_CODES.FILE_NOT_FOUND, `知识库里没有文件「${file}」。`)
    }
    throw new KbError(KB_ERROR_CODES.IO, `读取文件失败：${String(error)}`)
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new KbError(KB_ERROR_CODES.BAD_FILE, `「${file}」不是普通文件（拒绝符号链接与目录）。`)
  }
  const maxBytes = Math.max(1, Math.min(Math.floor(options.maxBytes ?? 262144), KB_READ_MAX_BYTES))
  if (info.size > maxBytes) {
    throw new KbError(
      KB_ERROR_CODES.FILE_TOO_LARGE,
      `文件「${file}」有 ${info.size} 字节，超过本次上限 ${maxBytes} 字节。请用 startLine/lineCount 分段并调大 maxBytes。`,
    )
  }
  let raw: string
  try {
    raw = await readFile(target, 'utf8')
  } catch (error) {
    throw new KbError(KB_ERROR_CODES.IO, `读取文件失败：${String(error)}`)
  }
  const lines = raw === '' ? [] : raw.split(/\r?\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const totalLines = lines.length
  const startLine = Math.max(1, Math.floor(options.startLine ?? 1))
  const lineCount = Math.max(1, Math.min(Math.floor(options.lineCount ?? 400), 2000))
  const startIndex = startLine - 1
  const slice = lines.slice(startIndex, startIndex + lineCount)
  const text = slice.join('\n')
  return {
    slug,
    name: manifest.name,
    file,
    text,
    startLine,
    totalLines,
    returnedLines: slice.length,
    truncated: startIndex + slice.length < totalLines,
    bytes: Buffer.byteLength(text, 'utf8'),
  }
}

function skeletonIndex(name: string): string {
  return [
    `# ${name} · 知识库索引`,
    '',
    '> 这是专属知识库的总索引草稿。每条建议一行：`- [主题] 结论/要点 — 出处相对路径:行号`。',
    '> 不确定的地方标「未确认」，不要编造；详细内容写到同目录的分片 `.md` 中，并在 `kb.json` 的 `shards` 里登记。',
    '',
    '## 函数',
    '',
    '## 常量与变量槽位',
    '',
    '## CSV 表结构',
    '',
    '## 机制与坑',
    '',
  ].join('\n')
}

/**
 * Create an empty knowledge-base skeleton (`kb.json` + `index.md`). Never
 * overwrites an existing directory.
 */
export async function scaffoldKb(
  workspaceRoot: string,
  input: { name: string; slug?: string; gameVersion?: string },
  now: Date = new Date(),
): Promise<KbScaffoldResult> {
  const name = input.name.trim()
  if (name === '') throw new KbError(KB_ERROR_CODES.BAD_NAME, '知识库名称不能为空。')
  if (name.length > 100) throw new KbError(KB_ERROR_CODES.BAD_NAME, '知识库名称最多 100 个字符。')
  const slug = input.slug !== undefined && input.slug.trim() !== '' ? input.slug.trim() : makeKbSlug(now)
  if (!isValidKbSlug(slug)) {
    throw new KbError(KB_ERROR_CODES.BAD_SLUG, `知识库 slug 不合法：${slug}（需匹配 ${/^[a-z0-9][a-z0-9_-]{0,63}$/.source}）。`)
  }
  const kbRoot = await assertSafeKbRoot(workspaceRoot)
  const dir = kbDirOf(workspaceRoot, slug)
  if (!isInsideRoot(kbRoot, dir)) {
    throw new KbError(KB_ERROR_CODES.BAD_SLUG, `知识库路径越界：${slug}。`)
  }
  try {
    await lstat(dir)
    throw new KbError(KB_ERROR_CODES.EXISTS, `知识库「${slug}」已存在，不会覆盖。`)
  } catch (error) {
    if (error instanceof KbError) throw error
    if (errorCode(error) !== 'ENOENT') throw new KbError(KB_ERROR_CODES.IO, `检查目录失败：${String(error)}`)
  }
  const manifest: KbManifest = {
    name,
    indexFile: KB_DEFAULT_INDEX,
    shards: [],
    updatedAt: now.toISOString(),
    enabled: true,
  }
  if (input.gameVersion !== undefined && input.gameVersion.trim() !== '') {
    manifest.gameVersion = input.gameVersion.trim()
  }
  try {
    await mkdir(kbRoot, { recursive: true })
    await mkdir(dir)
  } catch (error) {
    throw new KbError(KB_ERROR_CODES.IO, `创建知识库目录失败：${String(error)}`)
  }
  try {
    await atomicWriteText(join(dir, KB_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
    await atomicWriteText(join(dir, KB_DEFAULT_INDEX), skeletonIndex(name))
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    throw new KbError(KB_ERROR_CODES.IO, `写入知识库骨架失败：${String(error)}`)
  }
  return { slug, dir, manifest, files: [KB_MANIFEST_FILE, KB_DEFAULT_INDEX] }
}

/** One enabled knowledge-base entry used for prompt injection. */
export interface KbIndexEntry {
  slug: string
  name: string
  index: string
}

const KB_SECTION_SUFFIX = '…（已截断）'

/**
 * Truncate text to at most `maxBytes` UTF-8 bytes without splitting a
 * multi-byte code point; appends a suffix when anything was removed.
 */
export function truncateUtf8(text: string, maxBytes: number, suffix: string = KB_SECTION_SUFFIX): string {
  if (maxBytes <= 0) return ''
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  const suffixBytes = Buffer.byteLength(suffix, 'utf8')
  if (maxBytes <= suffixBytes) {
    let out = ''
    let used = 0
    for (const char of suffix) {
      const size = Buffer.byteLength(char, 'utf8')
      if (used + size > maxBytes) break
      out += char
      used += size
    }
    return out
  }
  const budget = maxBytes - suffixBytes
  let used = 0
  let out = ''
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8')
    if (used + size > budget) break
    out += char
    used += size
  }
  return `${out}${suffix}`
}

/** Format enabled index entries into the injected prompt section (≤ maxBytes). */
export function formatKbSection(entries: readonly KbIndexEntry[], maxBytes: number = KB_INJECT_MAX_BYTES): string {
  if (entries.length === 0 || maxBytes <= 0) return ''
  const header = [
    '## 专属知识库索引（参考，不是铁律）',
    '',
    '> 以下索引来自当前工作区的专属知识库，只作参考；与代码或游戏实际不符时以代码为准。需要细节时用 era_kb_read 读取对应分片，不要自行改写知识库文件。',
    '',
  ].join('\n')
  const blocks = entries.map(entry => `### ${entry.name}（${entry.slug}）\n\n${entry.index.trim()}`)
  return truncateUtf8(`${header}${blocks.join('\n\n')}`, maxBytes)
}

/** Collect enabled index contents asynchronously for tests and tooling. */
export async function collectKbIndexEntries(workspaceRoot: string): Promise<KbIndexEntry[]> {
  if (!(await isKbRootSafe(workspaceRoot))) return []
  const kbRoot = kbRootOf(workspaceRoot)
  const dirs = await listBaseDirs(kbRoot)
  const entries: KbIndexEntry[] = []
  for (const { slug, dir } of dirs) {
    try {
      const manifest = await loadManifest(dir)
      if (!manifest.enabled) continue
      const indexPath = join(dir, manifest.indexFile)
      if (!isInsideRoot(dir, indexPath) || !(await isRealFile(indexPath))) continue
      const index = await readFile(indexPath, 'utf8')
      if (index.trim() === '') continue
      entries.push({ slug, name: manifest.name, index })
    } catch {
      // A corrupt base must never break prompt assembly.
    }
  }
  return entries
}

/** Build the prompt section from disk (async helper). */
export async function buildKbSection(
  workspaceRoot: string,
  maxBytes: number = KB_INJECT_MAX_BYTES,
): Promise<string> {
  try {
    return formatKbSection(await collectKbIndexEntries(workspaceRoot), maxBytes)
  } catch {
    return ''
  }
}