/**
 * Encode / edit / write tests.
 *
 * The CP932 case is the one that matters: a round trip over real Japanese bytes
 * either reproduces the file byte for byte or the encoder is wrong.
 */

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { detectEol, encodeAs, encodeCp932 } from '../src/domain/encode.ts'
import { EraEditRangeError, planLineEdit } from '../src/domain/edit-erb.ts'
import { decodeErb, detectEncoding, countLines } from '../src/domain/encoding.ts'
import { lineStarts, readTextFile, sliceTextLines } from '../src/domain/read-erb.ts'
import { spliceCp932, writeErbText } from '../src/domain/write-erb.ts'
import { buildEditDiff, assertFullyRead, formatDiff } from '../src/tools/edit.ts'

/** A CP932 byte sequence: 口上 line plus a half-width kana and an ASCII tail. */
const CP932_SAMPLE = Buffer.concat([
  Buffer.from('@SAY '),
  Buffer.from([0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd]), // こんにちは
  Buffer.from('\r\n'),
  Buffer.from([0xb1]), // half-width ｱ
  Buffer.from('\r\n'),
])

test('encodeCp932 round-trips real CP932 bytes', () => {
  const { encoding } = detectEncoding(CP932_SAMPLE)
  assert.equal(encoding, 'cp932')
  const { text } = decodeErb(CP932_SAMPLE)
  const back = encodeCp932(text)
  assert.deepEqual(back.unmapped, [])
  assert.deepEqual([...back.bytes], [...CP932_SAMPLE])
})

test('encodeAs keeps exactly one BOM', () => {
  const bytes = encodeAs('abc', 'utf-8-bom', true)
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
  assert.equal(bytes.toString('utf8'), '\uFEFFabc')
  assert.equal(encodeAs('abc', 'utf-8', false).toString('utf8'), 'abc')
})

test('encodeAs refuses UTF-16 instead of writing a broken file', () => {
  assert.throws(() => encodeAs('abc', 'utf-16le', true), /not supported/)
})

test('encodeCp932 reports characters it cannot represent', () => {
  const { unmapped } = encodeCp932('ok 🎉')
  assert.deepEqual(unmapped, ['🎉'])
})

test('detectEol picks the dominant style', () => {
  assert.equal(detectEol('a\r\nb\r\nc'), 'crlf')
  assert.equal(detectEol('a\nb\nc\nd'), 'lf')
  assert.equal(detectEol('single'), 'none')
})

test('planLineEdit replaces a middle range and keeps CRLF', () => {
  const before = 'l1\r\nl2\r\nl3\r\nl4\r\n'
  const plan = planLineEdit(before, 2, 2, 'new2\nnew3')
  assert.equal(plan.text, 'l1\r\nnew2\r\nnew3\r\nl4\r\n')
  assert.equal(plan.replacedLines, 2)
  assert.equal(plan.insertedLines, 2)
  assert.equal(plan.eol, 'crlf')
})

test('planLineEdit inserts without consuming a line', () => {
  const plan = planLineEdit('a\nb\n', 2, 0, 'x')
  assert.equal(plan.text, 'a\nx\nb\n')
  assert.equal(plan.endLine, 0)
  assert.equal(plan.totalLinesAfter, 4)
})

test('planLineEdit appends after a last line without a newline', () => {
  const plan = planLineEdit('a\nb', 3, 0, 'c')
  assert.equal(plan.text, 'a\nb\nc')
})

test('planLineEdit deletes a range', () => {
  const plan = planLineEdit('a\nb\nc\n', 2, 1, '')
  assert.equal(plan.text, 'a\nc\n')
})

test('planLineEdit edits the phantom last line safely', () => {
  const plan = planLineEdit('a\nb\n', 2, 1, 'B')
  assert.equal(plan.text, 'a\nB\n')
})

test('planLineEdit refuses out-of-range edits', () => {
  assert.throws(() => planLineEdit('a\nb\n', 9, 1, 'x'), EraEditRangeError)
  assert.throws(() => planLineEdit('a\nb\n', 2, 5, 'x'), EraEditRangeError)
  assert.throws(() => planLineEdit('a\n', 1, -1, 'x'), EraEditRangeError)
})

test('buildEditDiff marks removals and additions with line numbers', () => {
  const before = 'a\nb\nc\nd\n'
  const plan = planLineEdit(before, 2, 1, 'B\nB2')
  const rows = buildEditDiff(before, plan)
  const text = formatDiff(rows)
  assert.match(text, /^- +2\| b$/m)
  assert.match(text, /^\+ +2\| B$/m)
  assert.match(text, /^\+ +3\| B2$/m)
})

test('EraFileError keeps its code visible in the message', async () => {
  const { EraFileError } = await import('../src/domain/read-erb.ts')
  const error = new EraFileError('boom', 'ERA_TEST_CODE')
  assert.equal(error.code, 'ERA_TEST_CODE')
  assert.match(error.message, /^\[ERA_TEST_CODE\] boom$/)
  assert.match(new EraFileError('[ERA_TEST_CODE] boom', 'ERA_TEST_CODE').message, /^\[ERA_TEST_CODE\] boom$/)
})

test('lineStarts counts lone CR as a line break, like countLines', () => {
  const text = 'a\rb\rc'
  assert.equal(countLines(text), 3)
  assert.deepEqual(lineStarts(text), [0, 2, 4])
  assert.equal(sliceTextLines(text, 2, 1).text, 'b\r')
})

test('planLineEdit keeps a lone-CR file on CR', () => {
  const plan = planLineEdit('a\rb\rc\r', 2, 1, 'B')
  assert.equal(plan.eol, 'cr')
  assert.equal(plan.text, 'a\rB\rc\r')
})

test('assertFullyRead refuses a truncated read', () => {
  assert.doesNotThrow(() => assertFullyRead({ path: 'a.erb', truncated: false }, 10))
  assert.throws(
    () => assertFullyRead({ path: 'a.erb', truncated: true }, 10),
    (error: unknown) => error instanceof Error && /ERA_EDIT_TOO_LARGE/.test(error.message),
  )
})

test('writeErbText leaves an unchanged file alone (no backup, no rewrite)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const file = join(root, 'SAME.ERB')
  try {
    await writeFile(file, CP932_SAMPLE)
    const read = await readTextFile(file, { maxBytes: 1024 })
    const outcome = await writeErbText(file, read.text, read, { backupRoot: join(root, '.b') })
    assert.equal(outcome.unchanged, true)
    assert.equal(outcome.backupPath, null)
    assert.deepEqual([...(await readFile(file))], [...CP932_SAMPLE])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writeErbText preserves CP932 bytes end to end and backs up', async () => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const file = join(root, 'MAIN.ERB')
  const backupRoot = join(root, '.backups')
  try {
    await writeFile(file, CP932_SAMPLE)
    const read = await readTextFile(file, { maxBytes: 1024 })
    const plan = planLineEdit(read.text, 1, 1, '@SAY おはよう')
    const outcome = await writeErbText(file, plan.text, read, { backupRoot })

    const after = await readFile(file)
    assert.equal(detectEncoding(after).encoding, 'cp932')
    assert.equal(decodeErb(after).text.split('\r\n')[0], '@SAY おはよう')
    assert.equal(outcome.bytes, after.byteLength)
    assert.ok(outcome.backupPath !== null)
    assert.deepEqual([...(await readFile(outcome.backupPath))], [...CP932_SAMPLE])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writeErbText keeps the BOM of a UTF-8 BOM file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const file = join(root, 'SUB.ERB')
  try {
    const original = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('A\nB\n', 'utf8')])
    await writeFile(file, original)
    const read = await readTextFile(file, { maxBytes: 1024 })
    assert.equal(read.bom, true)
    await writeErbText(file, planLineEdit(read.text, 2, 1, 'Bee').text, read, { backupRoot: join(root, '.b') })
    const after = await readFile(file)
    assert.deepEqual([...after.subarray(0, 3)], [0xef, 0xbb, 0xbf])
    assert.equal(after.subarray(3).toString('utf8'), 'A\nBee\n')
    assert.equal((await readFile(file)).filter(byte => byte === 0xef).length, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writeErbText refuses to replace a symbolic-link target', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const real = join(root, 'REAL.ERB')
  const link = join(root, 'LINK.ERB')
  try {
    await writeFile(real, CP932_SAMPLE)
    try {
      await symlink(real, link, 'file')
    } catch {
      t.skip('creating a file symlink needs Windows developer mode or elevation')
      return
    }
    const read = await readTextFile(link, { maxBytes: 1024 })
    await assert.rejects(
      writeErbText(link, `${read.text}@SAY changed\r\n`, read, { backupRoot: join(root, '.b') }),
      /symbolic link/,
    )
    assert.deepEqual([...(await readFile(real))], [...CP932_SAMPLE])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writeErbText refuses unencodable CP932 text and leaves the file untouched', async () => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const file = join(root, 'MAIN.ERB')
  try {
    await writeFile(file, CP932_SAMPLE)
    const read = await readTextFile(file, { maxBytes: 1024 })
    await assert.rejects(
      writeErbText(file, `${read.text}🎉\r\n`, read, { backupRoot: join(root, '.b') }),
      /not representable in CP932/,
    )
    assert.deepEqual([...(await readFile(file))], [...CP932_SAMPLE])
    assert.equal((await stat(file)).isFile(), true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writeErbText keeps untouched CP932 lines byte-identical even with duplicate mappings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const file = join(root, 'DUP.ERB')
  try {
    // 0x8790 is the NEC duplicate mapping of '≒'; our canonical encoder would
    // normally emit 0x81E0. The untouched line must keep its original bytes.
    const original = Buffer.concat([
      Buffer.from([0x87, 0x90]), // ≒ (NEC duplicate form)
      Buffer.from('\r\n'),
      Buffer.from('@SAY old'),
      Buffer.from('\r\n'),
    ])
    await writeFile(file, original)
    const read = await readTextFile(file, { maxBytes: 1024 })
    assert.equal(read.encoding, 'cp932')
    const plan = planLineEdit(read.text, 2, 1, '@SAY new')
    const outcome = await writeErbText(file, plan.text, read, { backupRoot: join(root, '.b'), expectedSha256: read.sha256 })
    assert.equal(outcome.verified, true)
    const after = await readFile(file)
    assert.deepEqual([...after.subarray(0, 2)], [0x87, 0x90])
    assert.match(after.toString('latin1'), /@SAY new/)
    assert.equal(outcome.sha256.length, 64)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('spliceCp932 rebuilds changed lines while preserving untouched raw chunks', () => {
  const original = Buffer.concat([Buffer.from([0x87, 0x90]), Buffer.from('\r\n'), Buffer.from('old\r\n')])
  const rebuilt = spliceCp932(original, decodeErb(original).text, '≒\r\nnew\r\n')
  assert.ok(rebuilt !== undefined)
  assert.deepEqual([...rebuilt!.subarray(0, 2)], [0x87, 0x90])
  assert.equal(rebuilt!.toString('latin1').endsWith('new\r\n'), true)
  assert.equal(spliceCp932(original, 'not the same layout', 'x'), undefined)
})

test('writeErbText refuses a stale source and leaves the newer content intact', async () => {
  const root = await mkdtemp(join(tmpdir(), 'era-write-'))
  const file = join(root, 'MAIN.ERB')
  try {
    await writeFile(file, CP932_SAMPLE)
    const read = await readTextFile(file, { maxBytes: 1024 })
    const external = Buffer.concat([CP932_SAMPLE, Buffer.from('@SAY external\r\n')])
    await writeFile(file, external)
    await assert.rejects(
      writeErbText(file, `${read.text}@SAY mine\r\n`, read, { backupRoot: join(root, '.b'), expectedSha256: read.sha256 }),
      (error: unknown) => error instanceof Error && /ERA_WRITE_STALE_SOURCE/.test(error.message),
    )
    assert.deepEqual([...(await readFile(file))], [...external])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
