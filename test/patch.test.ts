/**
 * Drift guard for the three-preset identity series.
 *
 * There is no YAML dependency in this package by design, so this test reads the
 * patch as text and checks the invariants that would otherwise silently drift:
 * three presets, three identities, three orders, and the same tool plugin.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'

const PATCH = join(import.meta.dirname, '..', 'cordis.patch.yml')

interface PresetBlock {
  id: string
  text: string
}

/** Split the insertion list into preset blocks without a YAML parser. */
function presetBlocks(source: string): PresetBlock[] {
  const starts = [...source.matchAll(/^ {4}- id: (preset-era[\w-]*)$/gm)]
  return starts.map((match, index) => {
    const from = match.index ?? 0
    const to = starts[index + 1]?.index ?? source.length
    return { id: match[1] ?? '', text: source.slice(from, to) }
  })
}

describe('cordis.patch.yml identity series', () => {
  test('declares exactly three era presets in self / persona / unrestricted order', async () => {
    const source = await readFile(PATCH, 'utf8')
    const blocks = presetBlocks(source)
    assert.deepEqual(blocks.map(block => block.id), [
      'preset-era',
      'preset-era-persona',
      'preset-era-unrestricted',
    ])
    const ids = blocks.map(block => new RegExp(`^ {8}id: (era[\\w-]*)$`, 'm').exec(block.text)?.[1])
    assert.deepEqual(ids, ['era', 'era-persona', 'era-unrestricted'])
  })

  test('maps each preset to one identity and one approval policy', async () => {
    const source = await readFile(PATCH, 'utf8')
    const blocks = presetBlocks(source)
    const expected = [
      { identity: 'self', approval: 'true', order: '5', label: '本体侧' },
      { identity: 'persona', approval: 'true', order: '6', label: '口上（剧本）侧' },
      { identity: 'unrestricted', approval: 'false', order: '7', label: '权限全开' },
    ]
    blocks.forEach((block, index) => {
      assert.match(block.text, new RegExp(`^ {8}order: ${expected[index]?.order}$`, 'm'))
      assert.match(block.text, new RegExp(`^ {14}identity: ${expected[index]?.identity}$`, 'm'))
      assert.match(block.text, new RegExp(`^ {14}requireWriteApproval: ${expected[index]?.approval}$`, 'm'))
      assert.match(block.text, new RegExp(`当前身份：\\*\\*${expected[index]?.label}\\*\\*`))
    })
  })

  test('every preset mounts the same tool plane and the era-tools row', async () => {
    const source = await readFile(PATCH, 'utf8')
    for (const block of presetBlocks(source)) {
      assert.match(block.text, /^ {10}- id: era-tools$/m)
      assert.match(block.text, /^ {12}name: dsh-era-harness\/tools$/m)
      assert.match(block.text, /^ {10}- id: tool-fs$/m)
      assert.match(block.text, /^ {10}- id: tool-pwsh$/m)
    }
  })

  test('root insert list has exactly one bare-name client row followed by three presets', async () => {
    const source = await readFile(PATCH, 'utf8')
    const insert = source.slice(source.indexOf('- insert:') + '- insert:'.length)
    const rootStarts = [...insert.matchAll(/^ {4}- id: ([\w-]+)$/gm)]
    assert.deepEqual(rootStarts.map(match => match[1]), [
      'era-harness-client',
      'preset-era',
      'preset-era-persona',
      'preset-era-unrestricted',
    ])
    const firstGap = (rootStarts[1]?.index ?? insert.length) - (rootStarts[0]?.index ?? 0)
    const rootRow = insert.slice(rootStarts[0]?.index ?? 0, (rootStarts[0]?.index ?? 0) + firstGap)
    assert.match(rootRow, /^ {6}name: dsh-era-harness$/m)
    assert.doesNotMatch(rootRow, /config:|dsh-era-harness\/tools|identity:|requireWriteApproval:/)
  })

  test('the old era id is preserved for existing sessions', async () => {
    const source = await readFile(PATCH, 'utf8')
    assert.match(source, /^ {8}id: era$/m)
    assert.match(source, /^ {8}name: Era 编辑模式 · 本体侧$/m)
  })
})
