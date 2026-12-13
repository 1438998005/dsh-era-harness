/**
 * Real-file verification for the write path.
 *
 * Usage: node scripts/verify-write.mjs "<path to a real .erb file>"
 *
 * Proves three things on a genuine Emuera file copied to a temp directory:
 * 1. a no-op edit (replacing a window with its own text) is byte-identical;
 * 2. a real edit changes exactly the lines it names and nothing else;
 * 3. the same content re-encoded as CP932 survives an edit byte-for-byte outside
 *    the edited line, and the file is still CP932 afterwards.
 *
 * The script prints only counts and hashes — never file content.
 */

import { createHash } from 'node:crypto'
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repo = fileURLToPath(new URL('..', import.meta.url))
const load = path => import(pathToFileURL(join(repo, 'lib', path)).href)
const { readTextFile, lineStarts } = await load('domain/read-erb.js')
const { planLineEdit } = await load('domain/edit-erb.js')
const { writeErbText } = await load('domain/write-erb.js')
const { encodeAs, encodeCp932 } = await load('domain/encode.js')
const { decodeErb, detectEncoding } = await load('domain/encoding.js')

const source = process.argv[2]
if (!source) {
  console.error('usage: node scripts/verify-write.mjs <file.erb>')
  process.exit(2)
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16)
const lines = text => {
  const parts = text.split(/\r\n|\n|\r/)
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop()
  return parts
}

const root = await mkdtemp(join(tmpdir(), 'era-verify-'))
const backupRoot = join(root, '.backups')
try {
  const target = join(root, basename(source))
  await copyFile(source, target)
  const original = await readFile(target)
  const read = await readTextFile(target, { maxBytes: 64 * 1024 * 1024 })
  const total = lineStarts(read.text).length
  console.log(`source      ${basename(source)}`)
  console.log(`bytes       ${original.byteLength}  sha ${sha(original)}`)
  console.log(`encoding    ${read.encoding}${read.bom ? ' +BOM' : ''}  lines ${total}`)

  // 1. no-op edit must not move a single byte.
  const pivot = Math.max(1, Math.floor(total / 2))
  const windowText = (await load('domain/read-erb.js')).sliceTextLines(read.text, pivot, 1).text
  const noop = planLineEdit(read.text, pivot, 1, windowText.replace(/\r?\n$/, ''))
  const noopOutcome = await writeErbText(target, noop.text, read, { backupRoot })
  const afterNoop = await readFile(target)
  console.log(`no-op       byte-identical: ${sha(afterNoop) === sha(original)}  unchanged=${noopOutcome.unchanged}  backup=${noopOutcome.backupPath ? 'created' : 'none'}`)

  // 2. real edit: rewrite the pivot line as a comment, keep everything else.
  const originalLines = lines(read.text)
  const marker = originalLines[pivot - 1] ?? ''
  const replacement = `; era_edit_erb verify ${Date.now()}`
  const plan = planLineEdit(read.text, pivot, 1, replacement)
  const outcome = await writeErbText(target, plan.text, read, { backupRoot })
  const afterEdit = await readFile(target)
  const editedLines = lines(decodeErb(afterEdit).text)
  let differing = 0
  for (let index = 0; index < Math.max(originalLines.length, editedLines.length); index++) {
    if (originalLines[index] !== editedLines[index]) differing += 1
  }
  console.log(`edit        line ${pivot} (${marker.length} chars -> ${replacement.length})`)
  console.log(`diff lines  ${differing} (expected 1)  bytes ${original.byteLength} -> ${outcome.bytes}`)
  console.log(`backup      ${outcome.backupPath ? 'yes' : 'NO'}  sha ${sha(await readFile(outcome.backupPath))}`)
  console.log(`backup == original: ${sha(await readFile(outcome.backupPath)) === sha(original)}`)
  console.log(`encoding kept: ${detectEncoding(afterEdit).encoding}, BOM kept: ${detectEncoding(afterEdit).bomLength === 3}`)

  // 3. CP932: re-encode the same real text, edit it, decode it back.
  const cp932 = encodeCp932(read.text)
  console.log(`cp932       unmapped ${cp932.unmapped.length}`)
  if (cp932.unmapped.length === 0) {
    const cpTarget = join(root, 'CP932.ERB')
    await writeFile(cpTarget, cp932.bytes)
    const cpRead = await readTextFile(cpTarget, { maxBytes: 64 * 1024 * 1024 })
    const cpPlan = planLineEdit(cpRead.text, pivot, 1, replacement)
    await writeErbText(cpTarget, cpPlan.text, cpRead, { backupRoot })
    const cpAfter = await readFile(cpTarget)
    const cpText = decodeErb(cpAfter).text
    const cpLines = lines(cpText)
    let cpDiff = 0
    for (let index = 0; index < Math.max(originalLines.length, cpLines.length); index++) {
      if (originalLines[index] !== cpLines[index]) cpDiff += 1
    }
    console.log(`cp932 edit  encoding ${detectEncoding(cpAfter).encoding}  diff lines ${cpDiff} (expected 1)`)
    const recoded = encodeAs(cpText, 'cp932', false)
    console.log(`cp932 stable (decode→encode == file bytes): ${sha(recoded) === sha(cpAfter)}`)
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
