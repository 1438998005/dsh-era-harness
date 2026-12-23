/**
 * Zero-dependency streaming `.tar.gz` reader for updater snapshots.
 *
 * Supports ustar prefix, pax extended `path`, GNU long names, 0-byte files,
 * and a single leading archive root directory (GitLab archives wrap files in
 * `<project>-<ref>/`). Directory entries, symlinks and other non-regular
 * entries are skipped; unsafe paths are rejected and reported.
 *
 * @module dsh-era-harness/domain/update/tar
 */

import { createGunzip } from 'node:zlib'
import { Readable } from 'node:stream'
import { MAX_FILE_BYTES, MAX_TAR_META_BYTES } from './constants.ts'
import { UPDATE_ERROR_CODES, UpdateError } from './errors.ts'
import { normalizeRelPath } from './hash.ts'

export interface TarSummary {
  files: number
  bytes: number
  rejected: string[]
}

export type TarFileHandler = (relPath: string, data: Buffer) => void | Promise<void>

export interface ParseTarOptions {
  /** Strip the first archive directory entry (GitLab archive root). Default true. */
  stripRoot?: boolean
}

class ByteQueue {
  private readonly iterator: AsyncIterator<Uint8Array>
  private readonly queue: Buffer[] = []
  private offset = 0
  private queued = 0
  private ended = false

  constructor(source: AsyncIterable<Uint8Array>) {
    this.iterator = source[Symbol.asyncIterator]()
  }

  private async pull(): Promise<boolean> {
    if (this.ended) return false
    const next = await this.iterator.next()
    if (next.done === true) {
      this.ended = true
      return false
    }
    if (next.value !== undefined) {
      const chunk = Buffer.isBuffer(next.value) ? next.value : Buffer.from(next.value)
      if (chunk.length > 0) {
        this.queue.push(chunk)
        this.queued += chunk.length
      }
    }
    return true
  }

  async read(length: number): Promise<Buffer | null> {
    if (length === 0) return Buffer.alloc(0)
    while (this.queued < length) {
      if (!(await this.pull())) return null
    }
    const out = Buffer.allocUnsafe(length)
    let written = 0
    while (written < length) {
      const head = this.queue[0]!
      const take = Math.min(head.length - this.offset, length - written)
      head.copy(out, written, this.offset, this.offset + take)
      written += take
      this.offset += take
      this.queued -= take
      if (this.offset === head.length) {
        this.queue.shift()
        this.offset = 0
      }
    }
    return out
  }

  async skip(length: number): Promise<void> {
    let left = length
    while (left > 0) {
      const step = Math.min(left, 64 * 1024)
      const chunk = await this.read(step)
      if (chunk === null) throw new UpdateError(UPDATE_ERROR_CODES.TAR, '压缩包在文件数据中途结束（文件可能不完整）。')
      left -= step
    }
  }

  async close(): Promise<void> {
    this.ended = true
    try {
      await this.iterator.return?.()
    } catch {
      // ignore stream close errors after parsing finished
    }
  }
}

function isAllZero(buffer: Buffer): boolean {
  for (let index = 0; index < buffer.length; index += 1) {
    if (buffer[index] !== 0) return false
  }
  return true
}

function readCString(buffer: Buffer, start: number, length: number): string {
  const end = buffer.indexOf(0, start)
  const sliceEnd = end < 0 || end > start + length ? start + length : end
  return buffer.subarray(start, sliceEnd).toString('utf8').trim()
}

function parseTarSize(buffer: Buffer): number | undefined {
  if (buffer.length === 0) return undefined
  if ((buffer[0]! & 0x80) !== 0) {
    // GNU base-256 encoding
    let value = 0
    for (let index = 1; index < buffer.length; index += 1) {
      value = value * 256 + buffer[index]!
    }
    return Number.isSafeInteger(value) ? value : undefined
  }
  const text = buffer.toString('ascii').replace(/\0/g, '').trim()
  if (text === '') return 0
  if (!/^[0-7]+$/.test(text)) return undefined
  const value = Number.parseInt(text, 8)
  return Number.isSafeInteger(value) ? value : undefined
}

function normalizeTarRelative(raw: string): string | undefined {
  // Reject absolute / UNC / drive paths before normalizing separators.
  if (raw.includes('\0')) return undefined
  const slash = raw.replace(/\\/g, '/')
  if (slash.startsWith('/') || /^[A-Za-z]:/.test(slash)) return undefined
  const kept: string[] = []
  for (const part of slash.split('/')) {
    if (part === '') continue
    const trimmed = part.trimEnd()
    if (trimmed === '' || trimmed === '.') continue
    if (/^[\s.]*$/.test(trimmed)) return undefined
    if (/^[A-Za-z]:/.test(trimmed)) return undefined
    kept.push(part)
  }
  if (kept.length === 0) return undefined
  return normalizeRelPath(kept.join('/'))
}

function parsePaxPath(text: string): string | undefined {
  for (const line of text.split('\n')) {
    const match = /^\d+ ([^=]+)=(.*)$/.exec(line.replace(/\r$/, ''))
    if (match !== null && match[1] === 'path') return match[2]
  }
  return undefined
}

/**
 * Stream-decompress and parse a `.tar.gz` snapshot, invoking `onFile` per
 * regular file. The callback is awaited before reading the next entry.
 */
export async function parseTarGz(
  input: AsyncIterable<Uint8Array> | Uint8Array,
  onFile: TarFileHandler,
  options: ParseTarOptions = {},
): Promise<TarSummary> {
  const stripRoot = options.stripRoot !== false
  let stream: AsyncIterable<Uint8Array>
  let gunzip: ReturnType<typeof createGunzip> | undefined
  if (input instanceof Uint8Array) {
    gunzip = createGunzip()
    Readable.from([Buffer.from(input)]).pipe(gunzip)
    stream = gunzip as unknown as AsyncIterable<Uint8Array>
  } else {
    gunzip = createGunzip()
    Readable.from(input as AsyncIterable<Buffer | Uint8Array>).pipe(gunzip)
    stream = gunzip as unknown as AsyncIterable<Uint8Array>
  }
  const queue = new ByteQueue(stream)
  const summary: TarSummary = { files: 0, bytes: 0, rejected: [] }
  let rootPrefix = ''
  let rootDecided = false
  let pendingLongName: string | undefined
  let pendingPaxPath: string | undefined
  let sawAnyHeader = false

  try {
    for (;;) {
      const header = await queue.read(512)
      if (header === null) {
        if (sawAnyHeader) {
          // Tar streams should end on zero blocks; tolerate a clean stop at EOF.
          break
        }
        break
      }
      if (isAllZero(header)) break
      sawAnyHeader = true
      const size = parseTarSize(header.subarray(124, 136))
      if (size === undefined) throw new UpdateError(UPDATE_ERROR_CODES.TAR, '压缩包里的 tar 头无法解析。')
      const typeFlagByte = header[156]!
      const typeFlag = typeFlagByte === 0 ? '0' : String.fromCharCode(typeFlagByte)
      const name = readCString(header, 0, 100)
      const prefix = readCString(header, 345, 155)
      const rawName = name === '' ? prefix : prefix === '' ? name : `${prefix}/${name}`
      const padded = size + ((512 - (size % 512)) % 512)
      const padding = padded - size

      if (typeFlag === 'x' || typeFlag === 'g' || typeFlag === 'L' || typeFlag === 'K') {
        if (size > MAX_TAR_META_BYTES) {
          throw new UpdateError(UPDATE_ERROR_CODES.TAR, '压缩包里的长路径元数据异常过大。')
        }
        const meta = size === 0 ? Buffer.alloc(0) : await queue.read(size)
        if (meta === null) throw new UpdateError(UPDATE_ERROR_CODES.TAR, '压缩包在元数据中途结束。')
        if (padding > 0) await queue.skip(padding)
        if (typeFlag === 'x') {
          const text = meta.toString('utf8').replace(/\0+$/, '')
          const paxPath = parsePaxPath(text)
          if (paxPath !== undefined) pendingPaxPath = paxPath
        } else if (typeFlag === 'L') {
          const longName = meta.toString('utf8').replace(/\0+$/, '').replace(/\n$/, '')
          if (longName !== '') pendingLongName = longName
        }
        continue
      }

      const rawResolved = pendingPaxPath ?? pendingLongName ?? rawName
      pendingPaxPath = undefined
      pendingLongName = undefined
      const isDirectory = typeFlag === '5' || rawResolved.endsWith('/')
      const isRegular = typeFlag === '0' || typeFlag === '7'

      // Consume data for non-regular entries too so the stream stays aligned.
      if (!isDirectory && !isRegular) {
        if (padded > MAX_FILE_BYTES) await queue.skip(padded)
        else if (size > 0) await queue.skip(size + padding)
        continue
      }

      const normalizedOriginal = normalizeTarRelative(rawResolved)
      if (normalizedOriginal === undefined) {
        summary.rejected.push(rawResolved.slice(0, 200))
        if (size > 0) await queue.skip(padded)
        continue
      }

      if (isDirectory) {
        if (stripRoot && !rootDecided) {
          rootDecided = true
          rootPrefix = `${normalizedOriginal}/`
        }
        if (size > 0) await queue.skip(padded)
        continue
      }

      rootDecided = true
      let relPath = normalizedOriginal
      if (rootPrefix !== '' && (relPath === rootPrefix.slice(0, -1) || relPath.startsWith(rootPrefix))) {
        if (relPath === rootPrefix.slice(0, -1)) {
          if (size > 0) await queue.skip(padded)
          continue
        }
        relPath = relPath.slice(rootPrefix.length)
      }
      const safeRel = normalizeRelPath(relPath)
      if (safeRel === undefined) {
        summary.rejected.push(rawResolved.slice(0, 200))
        if (size > 0) await queue.skip(padded)
        continue
      }
      if (size > MAX_FILE_BYTES) {
        summary.rejected.push(`${safeRel}（文件过大）`)
        await queue.skip(padded)
        continue
      }
      let data: Buffer
      if (size === 0) {
        data = Buffer.alloc(0)
      } else {
        const buffer = await queue.read(size)
        if (buffer === null) throw new UpdateError(UPDATE_ERROR_CODES.TAR, `压缩包在文件 ${safeRel} 中途结束。`)
        data = buffer
      }
      if (padding > 0) await queue.skip(padding)
      await onFile(safeRel, data)
      summary.files += 1
      summary.bytes += size
    }
    return summary
  } catch (error) {
    if (error instanceof UpdateError) throw error
    throw new UpdateError(UPDATE_ERROR_CODES.TAR, `压缩包解析失败：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await queue.close()
    gunzip?.destroy()
  }
}