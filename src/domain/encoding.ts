/**
 * Encoding-safe ERB text handling.
 *
 * eraTW / Emuera projects are mostly CP932 (Shift_JIS) with a minority of
 * UTF-8 files, some of them BOM-prefixed. Never assume UTF-8: decode by BOM
 * first, then by strict UTF-8 validation, and fall back to CP932.
 *
 * @module dsh-era-harness/domain/encoding
 */

/** Encodings this project recognises in ERB sources. */
export type ErbEncoding = 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be' | 'cp932'

/** A decoded ERB text plus the facts needed to write it back unchanged. */
export interface DecodedErb {
  /** Decoded text, BOM stripped. */
  text: string
  /** Detected source encoding. */
  encoding: ErbEncoding
  /** Whether the source carried a byte-order mark. */
  bom: boolean
}

const UTF8_BOM = 0xef
const BOM_LENGTH: Record<ErbEncoding, number> = {
  'utf-8-bom': 3,
  'utf-16le': 2,
  'utf-16be': 2,
  'utf-8': 0,
  cp932: 0,
}

/**
 * Detect the encoding of one ERB byte sequence.
 * @param buffer - raw file bytes.
 * @returns the detected encoding and its BOM length in bytes.
 */
export function detectEncoding(buffer: Uint8Array): { encoding: ErbEncoding; bomLength: number } {
  if (buffer.length >= 3 && buffer[0] === UTF8_BOM && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { encoding: 'utf-8-bom', bomLength: BOM_LENGTH['utf-8-bom'] }
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { encoding: 'utf-16le', bomLength: BOM_LENGTH['utf-16le'] }
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { encoding: 'utf-16be', bomLength: BOM_LENGTH['utf-16be'] }
  }
  return { encoding: isValidUtf8(buffer) ? 'utf-8' : 'cp932', bomLength: 0 }
}

/**
 * Check whether bytes are valid UTF-8 except for one incomplete trailing
 * multi-byte character. A truncated UTF-8 prefix stops after a UTF-8 lead
 * byte that still expects continuation bytes; CP932 lead/trail pairs do not
 * satisfy that UTF-8 state machine.
 */
function utf8HasTrailingFragment(buffer: Uint8Array): boolean {
  let expected = 0
  for (const byte of buffer) {
    if (expected > 0) {
      if (byte < 0x80 || byte > 0xbf) return false
      expected -= 1
      continue
    }
    if (byte <= 0x7f) expected = 0
    else if (byte >= 0xc2 && byte <= 0xdf) expected = 1
    else if (byte >= 0xe0 && byte <= 0xef) expected = 2
    else if (byte >= 0xf0 && byte <= 0xf4) expected = 3
    else return false
  }
  return expected > 0
}

/**
 * Detect encoding for a possibly byte-truncated prefix.
 *
 * A half multi-byte character can make strict UTF-8 validation fail. The
 * UTF-8 state machine still recognises a UTF-8 lead that lost its continuation;
 * non-UTF-8 bytes fall back to CP932. This is a best-effort truncated-read
 * signal; write-back still refuses a byte-truncated file.
 */
export function detectEncodingPrefix(buffer: Uint8Array): { encoding: ErbEncoding; bomLength: number } {
  if (buffer.length >= 3 && buffer[0] === UTF8_BOM && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { encoding: 'utf-8-bom', bomLength: BOM_LENGTH['utf-8-bom'] }
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { encoding: 'utf-16le', bomLength: BOM_LENGTH['utf-16le'] }
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { encoding: 'utf-16be', bomLength: BOM_LENGTH['utf-16be'] }
  }
  return { encoding: isValidUtf8(buffer) || utf8HasTrailingFragment(buffer) ? 'utf-8' : 'cp932', bomLength: 0 }
}

/**
 * Decide whether a byte sequence is well-formed UTF-8.
 * @param buffer - candidate bytes.
 * @returns true when a fatal UTF-8 decode succeeds.
 */
export function isValidUtf8(buffer: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    return true
  } catch {
    return false
  }
}

/**
 * Drop a trailing incomplete UTF-8 sequence from a truncated byte prefix.
 *
 * A byte cap can stop in the middle of a 2–4 byte character. The strict UTF-8
 * validator then fails, which can make the caller misclassify a UTF-8 file as
 * CP932. The returned prefix is the longest valid UTF-8 prefix within three
 * trailing bytes; the original buffer is returned when no safe prefix exists.
 */
export function trimTrailingUtf8Fragment(buffer: Uint8Array): Uint8Array {
  if (isValidUtf8(buffer)) return buffer
  const minimum = Math.max(0, buffer.length - 3)
  for (let keep = buffer.length - 1; keep > minimum; keep -= 1) {
    const prefix = buffer.subarray(0, keep)
    if (isValidUtf8(prefix)) return prefix
  }
  return buffer
}

/**
 * Decode ERB bytes into text, tolerating the encodings Emuera authors actually use.
 * @param buffer - raw file bytes, BOM included.
 * @returns decoded text plus its encoding facts.
 */
export function decodeErb(buffer: Uint8Array): DecodedErb {
  const { encoding, bomLength } = detectEncoding(buffer)
  const body = buffer.subarray(bomLength)
  switch (encoding) {
    case 'utf-16le':
      return { text: new TextDecoder('utf-16le').decode(body), encoding, bom: true }
    case 'utf-16be':
      return { text: new TextDecoder('utf-16be').decode(body), encoding, bom: true }
    case 'cp932':
      return { text: new TextDecoder('shift_jis').decode(body), encoding, bom: false }
    default:
      return { text: new TextDecoder('utf-8').decode(body), encoding, bom: bomLength > 0 }
  }
}

/**
 * Count lines the way Emuera authors do: CRLF, LF and lone CR each end a line.
 * @param text - decoded text.
 * @returns the number of line breaks plus a trailing partial line.
 */
export function countLines(text: string): number {
  if (text === '') return 0
  let lines = 1
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 0x0a) {
      lines += 1
    } else if (code === 0x0d) {
      lines += 1
      if (text.charCodeAt(index + 1) === 0x0a) index += 1
    }
  }
  return lines
}
