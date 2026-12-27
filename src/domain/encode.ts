/**
 * Encoding-safe text encoding and line-ending facts.
 *
 * The read side can be lossless with `TextDecoder`, but the write side needs an
 * **encoder**. The plugin has zero runtime dependencies, so CP932 is encoded from
 * a reverse table built once by decoding every valid Shift_JIS byte pair — the
 * same decoder Chromium and Node ship, just inverted. Round-tripping a real CP932
 * file through decode→encode is the test that keeps this honest.
 *
 * @module dsh-era-harness/domain/encode
 */

import type { ErbEncoding } from './encoding.ts'

/** Stable failure codes for the write path. */
export const ERA_WRITE_ERROR_CODES = {
  UNSUPPORTED_ENCODING: 'ERA_WRITE_UNSUPPORTED_ENCODING',
  UNMAPPED_CHAR: 'ERA_WRITE_UNMAPPED_CHAR',
  STALE_SOURCE: 'ERA_WRITE_STALE_SOURCE',
  ENCODING_DRIFT: 'ERA_WRITE_ENCODING_DRIFT',
  VERIFY_FAILED: 'ERA_WRITE_VERIFY_FAILED',
} as const

/** Line-ending styles a decoded text can carry. */
export type EolKind = 'none' | 'lf' | 'crlf' | 'cr'

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf])

/** Reused decoder: constructing one per character is the slow path. */
const CP932_DECODER = new TextDecoder('shift_jis', { fatal: true })

let cp932Table: Map<string, Buffer> | null = null

/**
 * Build the Shift_JIS character → bytes table by inverting the decoder.
 * @returns the cached table.
 */
function cp932ReverseTable(): Map<string, Buffer> {
  if (cp932Table !== null) return cp932Table
  const table = new Map<string, Buffer>()
  const put = (bytes: Buffer): void => {
    let char: string
    try {
      char = CP932_DECODER.decode(bytes)
    } catch {
      return
    }
    if (char === '' || char === '\uFFFD') return
    // First writer wins: Shift_JIS has a few duplicate mappings (e.g. backslash/yen),
    // and the canonical single-byte form is enumerated before double-byte pairs.
    if (!table.has(char)) table.set(char, bytes)
  }
  for (let byte = 0x00; byte <= 0x7f; byte++) put(Buffer.from([byte]))
  for (let byte = 0xa1; byte <= 0xdf; byte++) put(Buffer.from([byte]))
  for (let lead = 0x81; lead <= 0x9f; lead++) {
    for (let trail = 0x40; trail <= 0xfc; trail++) put(Buffer.from([lead, trail]))
  }
  for (let lead = 0xe0; lead <= 0xfc; lead++) {
    for (let trail = 0x40; trail <= 0xfc; trail++) put(Buffer.from([lead, trail]))
  }
  cp932Table = table
  return table
}

/** Result of encoding one string. */
export interface EncodedText {
  bytes: Buffer
  /** Characters the target encoding cannot represent. */
  unmapped: string[]
}

/**
 * Encode text as CP932 (Shift_JIS).
 * @param text - decoded text.
 * @returns bytes plus any characters that have no CP932 mapping.
 */
export function encodeCp932(text: string): EncodedText {
  const table = cp932ReverseTable()
  const chunks: Buffer[] = []
  const unmapped: string[] = []
  for (const char of text) {
    const bytes = table.get(char)
    if (bytes === undefined) {
      if (!unmapped.includes(char)) unmapped.push(char)
      chunks.push(Buffer.from([0x3f]))
    } else {
      chunks.push(bytes)
    }
  }
  return { bytes: Buffer.concat(chunks), unmapped }
}

/**
 * Encode text the way its source file was encoded.
 * @param text - decoded text, BOM excluded.
 * @param encoding - encoding detected on read.
 * @param bom - whether the source carried a BOM.
 * @returns the encoded bytes, BOM included when needed.
 * @throws Error with `ERA_WRITE_UNSUPPORTED_ENCODING` for UTF-16 sources.
 */
export function encodeAs(text: string, encoding: ErbEncoding, bom: boolean): Buffer {
  switch (encoding) {
    case 'utf-16le':
    case 'utf-16be': {
      const error = new Error(`Writing ${encoding} is not supported; convert the file to UTF-8 first`)
      ;(error as Error & { code?: string }).code = ERA_WRITE_ERROR_CODES.UNSUPPORTED_ENCODING
      throw error
    }
    case 'cp932': {
      const encoded = encodeCp932(text)
      if (encoded.unmapped.length > 0) {
        const error = new Error(`Characters not representable in CP932: ${encoded.unmapped.join(' ')}`)
        ;(error as Error & { code?: string }).code = ERA_WRITE_ERROR_CODES.UNMAPPED_CHAR
        throw error
      }
      return encoded.bytes
    }
    case 'utf-8-bom':
      return bom ? Buffer.concat([UTF8_BOM, Buffer.from(text, 'utf8')]) : Buffer.from(text, 'utf8')
    default:
      return Buffer.from(text, 'utf8')
  }
}

/**
 * Detect the dominant line ending of a decoded text.
 * @param text - decoded text.
 * @returns the dominant style; `none` for a single-line text.
 */
export function detectEol(text: string): EolKind {
  let crlf = 0
  let lf = 0
  let cr = 0
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 0x0a) {
      if (index > 0 && text.charCodeAt(index - 1) === 0x0d) crlf += 1
      else lf += 1
    } else if (code === 0x0d) {
      if (text.charCodeAt(index + 1) !== 0x0a) cr += 1
    }
  }
  if (crlf === 0 && lf === 0 && cr === 0) return 'none'
  if (crlf >= lf && crlf >= cr) return 'crlf'
  if (lf >= cr) return 'lf'
  return 'cr'
}

/**
 * Convert the separator of a line-ending style to characters.
 * @param eol - style.
 * @returns the separator text.
 */
export function eolText(eol: EolKind): string {
  if (eol === 'crlf') return '\r\n'
  if (eol === 'cr') return '\r'
  return '\n'
}
