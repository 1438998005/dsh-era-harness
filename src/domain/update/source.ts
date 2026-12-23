/**
 * Upstream snapshot sources: GitGud (GitLab API v4 archive), a local directory
 * of extracted files, or a local `.tar.gz` archive. All produce the same
 * `Map<relPath, {path,size,sha256}>` + `readFile(relPath)` interface.
 *
 * @module dsh-era-harness/domain/update/source
 */

import { createReadStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import {
  EXCLUDED_DIR_NAMES,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  MAX_UPDATE_FILES,
  UPSTREAM_BRANCH,
  UPSTREAM_HOST,
  UPSTREAM_PROJECT,
  UPSTREAM_URL,
} from './constants.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'
import { normalizeRelPath, requireAbsolute, safeJoin, sha256Buffer, sha256File } from './hash.ts'
import { parseTarGz } from './tar.ts'
import type { SourceFileInfo, UpdateSourceDescriptor, UpdateSourceKind } from './types.ts'

/** Unified snapshot source contract. */
export interface UpdateSource {
  readonly descriptor: UpdateSourceDescriptor
  listFiles(): Promise<Map<string, SourceFileInfo>>
  readFile(relPath: string): Promise<Buffer>
  dispose?(): Promise<void>
}

function checkFileLimit(count: number, totalBytes: number, size: number): void {
  if (count > MAX_UPDATE_FILES) {
    throw new UpdateError(UPDATE_ERROR_CODES.LIMIT, `更新源文件数量超过上限（${MAX_UPDATE_FILES} 个），已停止。`)
  }
  if (size > MAX_FILE_BYTES) {
    throw new UpdateError(UPDATE_ERROR_CODES.LIMIT, `更新源中存在超过 ${Math.floor(MAX_FILE_BYTES / 1024 / 1024)}MB 的单文件，已停止。`)
  }
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new UpdateError(UPDATE_ERROR_CODES.LIMIT, '更新源总体积超过上限，已停止。')
  }
}

function sortedMap(entries: Iterable<[string, SourceFileInfo]>): Map<string, SourceFileInfo> {
  return new Map([...entries].sort((a, b) => a[0].localeCompare(b[0])))
}

/** Upstream snapshot read from an extracted directory on disk. */
export class LocalDirSource implements UpdateSource {
  readonly descriptor: UpdateSourceDescriptor
  readonly root: string
  private files?: Map<string, SourceFileInfo>

  constructor(localPath: string) {
    this.root = requireAbsolute(localPath, '本地更新源目录')
    this.descriptor = { kind: 'dir', path: this.root }
  }

  async listFiles(): Promise<Map<string, SourceFileInfo>> {
    if (this.files !== undefined) return this.files
    const rootInfo = await lstat(this.root).catch(() => undefined)
    if (rootInfo === undefined || !rootInfo.isDirectory()) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `本地更新源目录不存在或不是目录：${this.root}`)
    }
    const excluded = new Set<string>(EXCLUDED_DIR_NAMES)
    const collected: Array<{ rel: string; abs: string; size: number }> = []
    let totalBytes = 0
    const walk = async (absDir: string, relDir: string): Promise<void> => {
      const entries = await readdir(absDir, { withFileTypes: true })
      for (const entry of entries) {
        const abs = join(absDir, entry.name)
        const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) {
          const lower = entry.name.toLowerCase()
          if (lower.startsWith('.') || excluded.has(lower)) continue
          await walk(abs, rel)
          continue
        }
        if (!entry.isFile()) continue
        const info = await lstat(abs)
        if (info.isSymbolicLink() || !info.isFile()) continue
        const normalized = normalizeRelPath(rel)
        if (normalized === undefined) continue
        checkFileLimit(collected.length + 1, totalBytes + info.size, info.size)
        totalBytes += info.size
        collected.push({ rel: normalized, abs, size: info.size })
      }
    }
    await walk(this.root, '')
    const map = new Map<string, SourceFileInfo>()
    let cursor = 0
    const workers = Array.from({ length: Math.min(8, Math.max(1, collected.length)) }, async () => {
      for (;;) {
        const index = cursor
        cursor += 1
        if (index >= collected.length) return
        const item = collected[index]!
        const sha256 = await sha256File(item.abs)
        map.set(item.rel, { path: item.rel, size: item.size, sha256 })
      }
    })
    await Promise.all(workers)
    this.files = sortedMap(map.entries())
    return this.files
  }

  async readFile(relPath: string): Promise<Buffer> {
    const files = await this.listFiles()
    const rel = normalizeRelPath(relPath)
    if (rel === undefined || !files.has(rel)) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `更新源里没有这个文件：${String(relPath)}`)
    }
    const abs = safeJoin(this.root, rel)
    const info = await lstat(abs).catch(() => undefined)
    if (info === undefined || !info.isFile() || info.isSymbolicLink()) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `更新源文件不存在或不是普通文件：${rel}`)
    }
    return readFile(abs)
  }
}

async function extractTarToCache(
  input: AsyncIterable<Uint8Array>,
  cacheDir: string,
  loadErrorCode: string,
): Promise<Map<string, SourceFileInfo>> {
  const map = new Map<string, SourceFileInfo>()
  let totalBytes = 0
  try {
    const summary = await parseTarGz(input, async (rel, data) => {
      checkFileLimit(map.size + 1, totalBytes + data.length, data.length)
      totalBytes += data.length
      const target = safeJoin(cacheDir, rel)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, data)
      map.set(rel, { path: rel, size: data.length, sha256: sha256Buffer(data) })
    })
    if (summary.rejected.length > 0) {
      throw new UpdateError(
        loadErrorCode,
        `压缩包包含不安全或过大的路径条目，已拒绝整个压缩包：${summary.rejected.slice(0, 5).join('、')}`,
      )
    }
    if (summary.files !== map.size) {
      throw new UpdateError(loadErrorCode, `压缩包文件计数不一致（解析 ${summary.files}，记录 ${map.size}）。`)
    }
    return sortedMap(map.entries())
  } catch (error) {
    if (error instanceof UpdateError) throw error
    throw new UpdateError(loadErrorCode, `读取压缩包失败：${error instanceof Error ? error.message : String(error)}`)
  }
}

/** Upstream snapshot read from a local `.tar.gz` archive (extracted to a temp cache). */
export class TarSource implements UpdateSource {
  readonly descriptor: UpdateSourceDescriptor
  readonly filePath: string
  private files: Map<string, SourceFileInfo> | undefined
  private cacheDir: string | undefined

  constructor(localPath: string) {
    this.filePath = requireAbsolute(localPath, '本地压缩包')
    this.descriptor = { kind: 'tar', path: this.filePath }
  }

  private async ensureLoaded(): Promise<Map<string, SourceFileInfo>> {
    if (this.files !== undefined) return this.files
    const info = await lstat(this.filePath).catch(() => undefined)
    if (info === undefined || !info.isFile()) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `本地压缩包不存在：${this.filePath}`)
    }
    if (!/\.(tar\.gz|tgz)$/i.test(this.filePath)) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, '离线压缩包只支持 .tar.gz / .tgz；.zip 请先解压后改用“解压好的文件夹”。')
    }
    const cacheDir = await mkdtemp(join(tmpdir(), 'era-update-tar-'))
    this.cacheDir = cacheDir
    try {
      const files = await extractTarToCache(createReadStream(this.filePath) as unknown as AsyncIterable<Uint8Array>, cacheDir, UPDATE_ERROR_CODES.TAR)
      this.files = files
      return files
    } catch (error) {
      await rm(cacheDir, { recursive: true, force: true }).catch(() => undefined)
      this.cacheDir = undefined
      throw error
    }
  }

  async listFiles(): Promise<Map<string, SourceFileInfo>> {
    return this.ensureLoaded()
  }

  async readFile(relPath: string): Promise<Buffer> {
    const files = await this.ensureLoaded()
    const rel = normalizeRelPath(relPath)
    if (rel === undefined || !files.has(rel)) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `压缩包里没有这个文件：${String(relPath)}`)
    }
    if (this.cacheDir === undefined) throw new UpdateError(UPDATE_ERROR_CODES.TAR, '压缩包缓存目录不可用。')
    return readFile(safeJoin(this.cacheDir, rel))
  }

  async dispose(): Promise<void> {
    if (this.cacheDir !== undefined) {
      await rm(this.cacheDir, { recursive: true, force: true }).catch(() => undefined)
      this.cacheDir = undefined
    }
  }
}

export interface GitGudSourceOptions {
  branch?: string
  host?: string
  projectPath?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/** Build the GitLab API v4 archive URL for a project/branch. */
export function buildGitLabArchiveUrl(options: { host?: string; projectPath?: string; branch?: string } = {}): string {
  const host = (options.host ?? UPSTREAM_HOST).replace(/\/+$/, '')
  const projectPath = options.projectPath ?? UPSTREAM_PROJECT
  const branch = options.branch ?? UPSTREAM_BRANCH
  return `${host}/api/v4/projects/${encodeURIComponent(projectPath)}/repository/archive.tar.gz?sha=${encodeURIComponent(branch)}`
}

/** Build the GitLab project API base URL (exported for tests / future tree calls). */
export function buildGitLabProjectApiBase(options: { host?: string; projectPath?: string } = {}): string {
  const host = (options.host ?? UPSTREAM_HOST).replace(/\/+$/, '')
  return `${host}/api/v4/projects/${encodeURIComponent(options.projectPath ?? UPSTREAM_PROJECT)}`
}

/** Upstream snapshot fetched from GitGud (GitLab archive endpoint). */
export class GitGudSource implements UpdateSource {
  readonly descriptor: UpdateSourceDescriptor
  readonly branch: string
  readonly host: string
  readonly projectPath: string
  readonly archiveUrl: string
  private readonly fetchImpl: typeof fetch | undefined
  private readonly timeoutMs: number
  private files: Map<string, SourceFileInfo> | undefined
  private cacheDir: string | undefined

  constructor(options: GitGudSourceOptions = {}) {
    this.branch = options.branch ?? UPSTREAM_BRANCH
    if (!/^[A-Za-z0-9._/-]+$/.test(this.branch)) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `更新分支名不合法：${this.branch}`)
    }
    this.host = options.host ?? UPSTREAM_HOST
    this.projectPath = options.projectPath ?? UPSTREAM_PROJECT
    this.fetchImpl = options.fetchImpl
    this.timeoutMs = options.timeoutMs ?? 120_000
    this.archiveUrl = buildGitLabArchiveUrl({ host: this.host, projectPath: this.projectPath, branch: this.branch })
    this.descriptor = {
      kind: 'gitgud',
      url: this.host === UPSTREAM_HOST && this.projectPath === UPSTREAM_PROJECT ? UPSTREAM_URL : `${this.host.replace(/\/+$/, '')}/${this.projectPath}`,
      branch: this.branch,
    }
  }

  private async ensureLoaded(): Promise<Map<string, SourceFileInfo>> {
    if (this.files !== undefined) return this.files
    const fetchFn = this.fetchImpl ?? globalThis.fetch
    if (typeof fetchFn !== 'function') {
      throw new UpdateError(UPDATE_ERROR_CODES.GITGUD, '当前环境没有可用的 fetch，无法联网更新；请改用本地目录或 .tar.gz 压缩包。')
    }
    let response: Response
    try {
      response = await fetchFn(this.archiveUrl, {
        headers: { accept: 'application/octet-stream' },
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new UpdateError(
        UPDATE_ERROR_CODES.GITGUD,
        `连不上社区服务器（${detail}）。可以改用本地目录或 .tar.gz 压缩包作为离线更新源。`,
      )
    }
    if (!response.ok) {
      const hint = response.status === 403 || response.status === 404
        ? '这个更新源打不开了，可能地址变了'
        : '社区服务器返回错误'
      throw new UpdateError(UPDATE_ERROR_CODES.GITGUD, `${hint}（HTTP ${response.status}）。`)
    }
    const body = response.body
    if (body === null || typeof body === 'undefined') {
      throw new UpdateError(UPDATE_ERROR_CODES.GITGUD, '社区服务器返回了空响应。')
    }
    const cacheDir = await mkdtemp(join(tmpdir(), 'era-update-gitgud-'))
    this.cacheDir = cacheDir
    try {
      const files = await extractTarToCache(body as unknown as AsyncIterable<Uint8Array>, cacheDir, UPDATE_ERROR_CODES.GITGUD)
      this.files = files
      return files
    } catch (error) {
      await rm(cacheDir, { recursive: true, force: true }).catch(() => undefined)
      this.cacheDir = undefined
      throw error
    }
  }

  async listFiles(): Promise<Map<string, SourceFileInfo>> {
    return this.ensureLoaded()
  }

  async readFile(relPath: string): Promise<Buffer> {
    const files = await this.ensureLoaded()
    const rel = normalizeRelPath(relPath)
    if (rel === undefined || !files.has(rel)) {
      throw new UpdateError(UPDATE_ERROR_CODES.BAD_PATH, `更新源里没有这个文件：${String(relPath)}`)
    }
    if (this.cacheDir === undefined) throw new UpdateError(UPDATE_ERROR_CODES.GITGUD, '更新缓存目录不可用。')
    return readFile(safeJoin(this.cacheDir, rel))
  }

  async dispose(): Promise<void> {
    if (this.cacheDir !== undefined) {
      await rm(this.cacheDir, { recursive: true, force: true }).catch(() => undefined)
      this.cacheDir = undefined
    }
  }
}

export interface CreateSourceOptions {
  gameRoot: string
  /** Optional explicit kind; when omitted, `localPath` or the previous state decides. */
  source?: string
  localPath?: string
  branch?: string
  previous?: UpdateSourceDescriptor
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/** Resolve which source adapter to use for check/apply. */
export async function createUpdateSource(options: CreateSourceOptions): Promise<UpdateSource> {
  const localInput = typeof options.localPath === 'string' && options.localPath.trim() !== '' ? options.localPath.trim() : undefined
  if (options.source !== undefined && options.source !== '' && options.source !== 'gitgud' && options.source !== 'local' && options.source !== 'dir' && options.source !== 'tar') {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `不支持的更新源类型：${options.source}（可用：gitgud、local、dir、tar）`)
  }
  let local = localInput
  if (local === undefined && options.previous !== undefined && (options.previous.kind === 'dir' || options.previous.kind === 'tar') && typeof options.previous.path === 'string') {
    const previousInfo = await lstat(options.previous.path).catch(() => undefined)
    if (previousInfo !== undefined) local = options.previous.path
  }
  if (options.source === 'local' && local === undefined) {
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, '选择本地更新源时必须提供 localPath（解压好的文件夹或 .tar.gz 压缩包绝对路径）。')
  }
  if (local !== undefined) {
    const abs = resolve(local)
    const info = await lstat(abs).catch(() => undefined)
    if (info === undefined) throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `本地更新源不存在：${abs}`)
    if (info.isDirectory()) return new LocalDirSource(abs)
    if (info.isFile()) {
      if (/\.zip$/i.test(abs)) {
        throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, '离线包暂不支持 .zip；请先解压，然后改用“解压好的文件夹”作为本地更新源。')
      }
      return new TarSource(abs)
    }
    throw new UpdateError(UPDATE_ERROR_CODES.BAD_SOURCE, `本地更新源既不是目录也不是文件：${abs}`)
  }
  return new GitGudSource({
    ...(options.branch !== undefined && options.branch !== '' ? { branch: options.branch } : {}),
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  })
}

/** Parse `NOW_VERSION = 20261220` from an `ERB/DIM.ERH` text. */
export function parseNowVersion(text: string): string | undefined {
  const match = /^\s*NOW_VERSION\s*=\s*"?([0-9A-Za-z._-]+)"?/im.exec(text)
  return match?.[1]
}