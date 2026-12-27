/**
 * Encoding-safe text reads for the era preset.
 *
 * One read returns both the decoded text and the facts a later write needs
 * (encoding, BOM, byte length), so an edit round-trip never silently
 * re-encodes a CP932 file. ERB is the common case; engine logs use the same
 * detector through {@link readTextFile}.
 *
 * @module dsh-era-harness/domain/read-erb
 */

import { createHash } from 'node:crypto'
import { open, stat } from 'node:fs/promises'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { countLines, decodeErb, detectEncodingPrefix, trimTrailingUtf8Fragment } from './encoding.ts'
import type { ErbEncoding } from './encoding.ts'

/** Stable failure codes surfaced to the model. */
export const ERA_ERROR_CODES = {
  NOT_FOUND: 'ERA_FILE_NOT_FOUND',
  NOT_A_FILE: 'ERA_NOT_A_FILE',
  NOT_ERB: 'ERA_NOT_ERB',
  READ_FAILED: 'ERA_READ_FAILED',
} as const

/** A read failure the model can act on. */
export class EraFileError extends HarnessError {
  /**
   * @param message - human-readable cause.
   * @param code - stable machine code, prefixed to the message so it survives
   *   hosts that render only `error.message`.
   * @param options - optional cause.
   */
  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message.startsWith(`[${code}]`) ? message : `[${code}] ${message}`, code, options)
  }
}

/** Options shared by every encoding-safe read. */
export interface ReadTextOptions {
  /** Hard cap on source bytes; the returned text is truncated past it. */
  maxBytes: number
  /** Caller cancellation forwarded to the filesystem read. */
  signal?: AbortSignal
}

/** True for both DOMException AbortError and Node's ABORT_ERR. */
function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const code = (error as NodeJS.ErrnoException).code
  return error.name === 'AbortError' || code === 'ABORT_ERR' || code === 'ECANCELED'
}

/** Throw the caller's abort reason without turning it into a read failure. */
function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return
  if (signal.reason instanceof Error) throw signal.reason
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  throw error
}

function alignUtf16TruncatedPrefix(raw: Buffer, bomLength: number): Uint8Array {
  let body = raw.subarray(bomLength)
  if (body.length % 2 !== 0) body = body.subarray(0, body.length - 1)
  if (bomLength === 2 && body.length >= 2) {
    const last = body.readUInt16LE(body.length - 2)
    if (last >= 0xd800 && last <= 0xdbff) body = body.subarray(0, body.length - 2)
  }
  return Buffer.concat([raw.subarray(0, bomLength), body])
}

/**
 * Keep the decoded prefix on a character boundary when the byte cap truncates.
 * Detection still runs on the raw prefix so a CP932 file whose ASCII prefix is
 * valid UTF-8 is not misclassified. Only UTF-8/UTF-16 prefixes are aligned.
 */
function safeTruncatedPrefix(raw: Buffer, truncated: boolean): { body: Uint8Array; confidence: EncodingConfidence; detected: { encoding: ErbEncoding; bomLength: number } } {
  if (!truncated) return { body: raw, confidence: 'certain', detected: detectEncodingPrefix(raw) }

  const detected = detectEncodingPrefix(raw)
  const utf8Bom = detected.encoding === 'utf-8-bom'
  const utf16 = detected.encoding === 'utf-16le' || detected.encoding === 'utf-16be'

  if (utf16) {
    return { body: alignUtf16TruncatedPrefix(raw, 2), confidence: 'truncated', detected }
  }
  if (utf8Bom) {
    const body = trimTrailingUtf8Fragment(raw.subarray(3))
    return { body: Buffer.concat([raw.subarray(0, 3), body]), confidence: 'truncated', detected }
  }
  if (detected.encoding === 'utf-8') {
    return { body: trimTrailingUtf8Fragment(raw), confidence: 'truncated', detected }
  }
  return { body: raw, confidence: 'truncated', detected }
}

/** Confidence of the encoding detection after a truncated read. */
export type EncodingConfidence = 'certain' | 'truncated'

/** One text file as the model sees it. */
export interface TextReadResult {
  /** Absolute path as requested. */
  path: string
  /** Decoded text (BOM stripped, possibly truncated). */
  text: string
  /** Detected source encoding. */
  encoding: ErbEncoding
  /** Whether the source carried a BOM. */
  bom: boolean
  /** Size of the whole file in bytes. */
  bytes: number
  /** SHA-256 of the bytes actually read (the whole file when not truncated). */
  sha256: string
  /** Whether `maxBytes` cut the text short. */
  truncated: boolean
  /**
   * Whether encoding detection may be affected by the byte cap. Truncated
   * reads still refuse write-back through {@link assertWindowFullyRead}.
   */
  encodingConfidence: EncodingConfidence
}

/** One ERB file as the model sees it. */
export interface ErbReadResult extends TextReadResult {
  /** Line count of the returned text. */
  lines: number
}

/**
 * Read any project text file without assuming UTF-8.
 * @param path - absolute path to the file.
 * @param options - byte cap and cancellation.
 * @returns decoded text plus encoding facts.
 * @throws EraFileError with a stable code for missing, non-file or unreadable targets.
 */
export async function readTextFile(path: string, options: ReadTextOptions): Promise<TextReadResult> {
  const cap = Math.floor(options.maxBytes)
  if (!Number.isFinite(options.maxBytes) || cap < 1) {
    throw new EraFileError(
      `maxBytes must be a positive number, got ${String(options.maxBytes)}`,
      ERA_ERROR_CODES.READ_FAILED,
    )
  }
  throwIfAborted(options.signal)

  let size: number
  try {
    const info = await stat(path)
    if (!info.isFile()) throw new EraFileError(`Not a regular file: ${path}`, ERA_ERROR_CODES.NOT_A_FILE)
    size = info.size
  } catch (error) {
    if (error instanceof EraFileError) throw error
    if (isAbortError(error)) throw error
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') throw new EraFileError(`File not found: ${path}`, ERA_ERROR_CODES.NOT_FOUND, { cause: error })
    throw new EraFileError(`Cannot stat ${path}: ${String(code ?? error)}`, ERA_ERROR_CODES.READ_FAILED, { cause: error })
  }

  let raw: Buffer
  try {
    const handle = await open(path, 'r')
    try {
      // Reading only the cap keeps a multi-gigabyte log from being loaded into
      // memory just to throw away all but the first few megabytes. Allocate only
      // what the stat size actually needs, not a full cap for every tiny config.
      const readLimit = Math.min(cap, Math.max(1, size))
      const buffer = Buffer.allocUnsafe(readLimit)
      let offset = 0
      while (offset < readLimit) {
        throwIfAborted(options.signal)
        const { bytesRead } = await handle.read(buffer, offset, readLimit - offset, offset)
        if (bytesRead === 0) break
        offset += bytesRead
      }
      throwIfAborted(options.signal)
      raw = buffer.subarray(0, offset)
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (isAbortError(error)) throw error
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') throw new EraFileError(`File not found: ${path}`, ERA_ERROR_CODES.NOT_FOUND, { cause: error })
    throw new EraFileError(`Cannot read ${path}: ${String(code ?? error)}`, ERA_ERROR_CODES.READ_FAILED, { cause: error })
  }

  const truncated = size > cap
  const sha256 = createHash('sha256').update(raw).digest('hex')
  const { body, confidence, detected } = safeTruncatedPrefix(raw, truncated)
  const decoded = decodeErb(body)

  return {
    path,
    text: decoded.text,
    encoding: detected.encoding,
    bom: detected.bomLength > 0,
    bytes: size,
    sha256,
    truncated,
    encodingConfidence: confidence,
  }
}

/**
 * Read one ERB source file without assuming UTF-8.
 * @param path - absolute path to the `.erb` file.
 * @param options - byte cap and cancellation.
 * @returns decoded text plus encoding facts.
 * @throws EraFileError with a stable code for missing, non-file, non-ERB or unreadable targets.
 */
export async function readErbFile(path: string, options: ReadTextOptions): Promise<ErbReadResult> {
  if (!path.toLowerCase().endsWith('.erb')) {
    throw new EraFileError(`Not an ERB file: ${path}`, ERA_ERROR_CODES.NOT_ERB)
  }
  const read = await readTextFile(path, options)
  return { ...read, lines: countLines(read.text) }
}

/** One line window of a decoded ERB file. */
export interface ErbLineWindow {
  /** Text of the selected lines, separators preserved verbatim. */
  text: string
  /** 1-based first line included. */
  startLine: number
  /** 1-based last line included; 0 when the window is empty. */
  endLine: number
  /** Lines in the whole text. */
  totalLines: number
}

/**
 * Offsets at which each line of a decoded text starts.
 *
 * A trailing newline yields one extra (empty) line, matching {@link countLines};
 * every consumer that slices by line must use the same numbering.
 *
 * @param text - decoded text.
 * @returns 0-based offsets, one per line; empty for an empty text.
 */
export function lineStarts(text: string): number[] {
  if (text === '') return []
  const starts: number[] = [0]
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 0x0a) {
      starts.push(index + 1)
    } else if (code === 0x0d) {
      if (text.charCodeAt(index + 1) === 0x0a) index += 1
      starts.push(index + 1)
    }
  }
  return starts
}

/**
 * Cut a decoded ERB text to one line window, keeping the original line endings.
 *
 * Emuera authors edit 200 KB 口上 files; sending one whole file per turn costs
 * tens of thousands of tokens. Slicing by line lets the model page through a file
 * without the read layer ever rewriting its bytes.
 *
 * @param text - decoded text (BOM already stripped).
 * @param startLine - 1-based first line; values below 1 are clamped to 1.
 * @param lineCount - how many lines to keep; 0 or undefined keeps to the end.
 * @returns the window plus the numbering the model needs to ask for the next page.
 */
export function sliceTextLines(text: string, startLine: number, lineCount?: number): ErbLineWindow {
  const starts = lineStarts(text)
  const totalLines = starts.length
  if (totalLines === 0) return { text: '', startLine: 1, endLine: 0, totalLines: 0 }

  const from = Math.max(1, Number.isFinite(startLine) ? Math.floor(startLine) : 1)
  if (from > totalLines) return { text: '', startLine: from, endLine: 0, totalLines }
  const count = lineCount === undefined || !Number.isFinite(lineCount) || lineCount <= 0
    ? totalLines - from + 1
    : Math.min(Math.floor(lineCount), totalLines - from + 1)
  const to = from + count - 1

  const begin = starts[from - 1] ?? text.length
  const end = to < totalLines ? starts[to] ?? text.length : text.length
  return { text: text.slice(begin, end), startLine: from, endLine: to, totalLines }
}
