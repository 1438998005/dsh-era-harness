import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { ERA_ERROR_CODES, EraFileError, readErbFile, readTextFile, sliceTextLines } from '../src/domain/read-erb.ts'
import { assertWindowFullyRead } from '../src/tools.ts'
import { isInsideRoot } from '../src/policy.ts'

const CP932_LINE = Buffer.from('5052494e54464f524d20' + '82b182f182c982bf82cd', 'hex')

let root: string

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-era-'))
})

after(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('readErbFile', () => {
  it('reads a CP932 file and reports its encoding', async () => {
    const file = join(root, 'cp932.erb')
    await writeFile(file, CP932_LINE)
    const result = await readErbFile(file, { maxBytes: 1024 })
    assert.equal(result.encoding, 'cp932')
    assert.equal(result.bom, false)
    assert.equal(result.text, 'PRINTFORM こんにちは')
    assert.equal(result.bytes, CP932_LINE.byteLength)
    assert.equal(result.truncated, false)
    assert.equal(result.lines, 1)
  })

  it('keeps the BOM out of the text but reports it', async () => {
    const file = join(root, 'bom.erb')
    await writeFile(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('; メモ', 'utf8')]))
    const result = await readErbFile(file, { maxBytes: 1024 })
    assert.equal(result.encoding, 'utf-8-bom')
    assert.equal(result.bom, true)
    assert.equal(result.text, '; メモ')
  })

  it('truncates past the byte cap and says so', async () => {
    const file = join(root, 'big.erb')
    await writeFile(file, Buffer.from('a'.repeat(100), 'utf8'))
    const result = await readErbFile(file, { maxBytes: 10 })
    assert.equal(result.truncated, true)
    assert.equal(result.text.length, 10)
    assert.equal(result.bytes, 100)
    assert.equal(result.encodingConfidence, 'truncated')
  })

  it('keeps a truncated UTF-8 prefix on a character boundary', async () => {
    const file = join(root, 'utf8-truncated.erb')
    await writeFile(file, Buffer.from('日'.repeat(400), 'utf8'))
    const result = await readErbFile(file, { maxBytes: 1024 })
    assert.equal(result.truncated, true)
    assert.equal(result.encoding, 'utf-8')
    assert.equal(result.encodingConfidence, 'truncated')
    assert.equal(result.text.length, 341)
    assert.equal(result.text.includes('�'), false)
  })

  it('does not misclassify a truncated CP932 prefix as UTF-8', async () => {
    const file = join(root, 'cp932-truncated.erb')
    await writeFile(file, CP932_LINE)
    const result = await readTextFile(file, { maxBytes: 12 })
    assert.equal(result.truncated, true)
    assert.equal(result.encoding, 'cp932')
    assert.equal(result.encodingConfidence, 'truncated')
  })

  it('refuses a non-erb target', async () => {
    await assert.rejects(
      () => readErbFile(join(root, 'notes.txt'), { maxBytes: 10 }),
      (error: unknown) => error instanceof EraFileError && error.code === ERA_ERROR_CODES.NOT_ERB,
    )
  })

  it('reports a missing file with a stable code', async () => {
    await assert.rejects(
      () => readErbFile(join(root, 'missing.erb'), { maxBytes: 10 }),
      (error: unknown) => error instanceof EraFileError && error.code === ERA_ERROR_CODES.NOT_FOUND,
    )
  })

  it('rejects a non-positive byte cap before touching the disk', async () => {
    for (const maxBytes of [0, -1, Number.NaN]) {
      await assert.rejects(
        () => readTextFile(join(root, 'any.erb'), { maxBytes }),
        (error: unknown) => error instanceof EraFileError && error.code === ERA_ERROR_CODES.READ_FAILED,
      )
    }
  })
})

describe('assertWindowFullyRead', () => {
  it('accepts a complete read', () => {
    assert.doesNotThrow(() => assertWindowFullyRead({ path: 'A.ERB', truncated: false }, 32))
  })

  it('refuses a window over a byte-truncated read', () => {
    assert.throws(
      () => assertWindowFullyRead({ path: 'A.ERB', truncated: true }, 32),
      (error: unknown) => error instanceof EraFileError && error.code === ERA_ERROR_CODES.READ_FAILED,
    )
  })
})

describe('sliceTextLines', () => {
  const CRLF = '第一行\r\n第二行\r\n第三行\r\n第四行'

  it('keeps the requested window and its CRLF endings', () => {
    const window = sliceTextLines(CRLF, 2, 2)
    assert.equal(window.text, '第二行\r\n第三行\r\n')
    assert.equal(window.startLine, 2)
    assert.equal(window.endLine, 3)
    assert.equal(window.totalLines, 4)
  })

  it('runs to the end when lineCount is omitted', () => {
    const window = sliceTextLines(CRLF, 3)
    assert.equal(window.text, '第三行\r\n第四行')
    assert.equal(window.endLine, 4)
  })

  it('numbers the phantom last line a trailing newline creates', () => {
    const window = sliceTextLines('a\n', 2, 1)
    assert.equal(window.totalLines, 2)
    assert.equal(window.text, '')
    assert.equal(window.startLine, 2)
    assert.equal(window.endLine, 2)
  })

  it('returns an empty window past the end', () => {
    const window = sliceTextLines(CRLF, 99, 5)
    assert.equal(window.text, '')
    assert.equal(window.endLine, 0)
    assert.equal(window.totalLines, 4)
  })

  it('handles an empty text', () => {
    assert.deepEqual(sliceTextLines('', 1, 10), { text: '', startLine: 1, endLine: 0, totalLines: 0 })
  })

  it('clamps a startLine below 1', () => {
    assert.equal(sliceTextLines(CRLF, 0, 1).text, '第一行\r\n')
  })
})

describe('isInsideRoot', () => {
  it('accepts a child path', () => {
    assert.equal(isInsideRoot('D:\\game', 'D:\\game\\erb\\a.erb'), true)
  })

  it('rejects a sibling escape', () => {
    assert.equal(isInsideRoot('D:\\game', 'D:\\other\\a.erb'), false)
  })

  it('rejects a traversal escape', () => {
    assert.equal(isInsideRoot('D:\\game', 'D:\\game\\..\\other\\a.erb'), false)
  })

  it('rejects relative input', () => {
    assert.equal(isInsideRoot('D:\\game', 'erb\\a.erb'), false)
  })
})
