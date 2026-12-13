import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { countLines, decodeErb, detectEncoding, isValidUtf8 } from '../src/domain/encoding.ts'

const utf8 = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, 'utf8'))
/** Build bytes from a hex literal; CP932 has no Node encoder, so fixtures are literal. */
const hex = (value: string): Uint8Array => new Uint8Array(Buffer.from(value.replace(/\s+/g, ''), 'hex'))
/** `PRINTFORM ` + こんにちは, all Shift_JIS. */
const CP932_LINE = hex('50 52 49 4e 54 46 4f 52 4d 20 82 b1 82 f1 82 c9 82 bf 82 cd')

describe('detectEncoding', () => {
  it('recognises a UTF-8 BOM', () => {
    const buffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('あ', 'utf8')])
    assert.deepEqual(detectEncoding(buffer), { encoding: 'utf-8-bom', bomLength: 3 })
  })

  it('recognises UTF-16 LE and BE BOMs', () => {
    assert.equal(detectEncoding(Buffer.from([0xff, 0xfe, 0x41, 0x00])).encoding, 'utf-16le')
    assert.equal(detectEncoding(Buffer.from([0xfe, 0xff, 0x00, 0x41])).encoding, 'utf-16be')
  })

  it('treats valid UTF-8 without a BOM as UTF-8', () => {
    assert.equal(detectEncoding(utf8('; コメント')).encoding, 'utf-8')
  })

  it('falls back to CP932 for invalid UTF-8', () => {
    assert.equal(detectEncoding(CP932_LINE).encoding, 'cp932')
  })

  it('treats an empty file as UTF-8', () => {
    assert.equal(detectEncoding(new Uint8Array()).encoding, 'utf-8')
  })
})

describe('isValidUtf8', () => {
  it('accepts ASCII', () => {
    assert.equal(isValidUtf8(utf8('PRINTFORM hello')), true)
  })

  it('rejects a CP932 lead byte pair', () => {
    assert.equal(isValidUtf8(hex('82 a0')), false)
  })
})

describe('decodeErb', () => {
  it('decodes CP932 without mangling kana', () => {
    const decoded = decodeErb(CP932_LINE)
    assert.equal(decoded.encoding, 'cp932')
    assert.equal(decoded.bom, false)
    assert.equal(decoded.text, 'PRINTFORM こんにちは')
  })

  it('strips the UTF-8 BOM from the text', () => {
    const buffer = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('; メモ', 'utf8')])
    const decoded = decodeErb(buffer)
    assert.equal(decoded.encoding, 'utf-8-bom')
    assert.equal(decoded.bom, true)
    assert.equal(decoded.text, '; メモ')
    assert.equal(decoded.text.charCodeAt(0), 0x3b)
  })

  it('round-trips UTF-16 LE', () => {
    const text = '; メモ'
    const buffer = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
    assert.equal(decodeErb(buffer).text, text)
  })
})

describe('countLines', () => {
  it('counts CRLF, LF and lone CR', () => {
    assert.equal(countLines('a\r\nb\nc\rd'), 4)
  })

  it('reports zero for empty text', () => {
    assert.equal(countLines(''), 0)
  })
})
