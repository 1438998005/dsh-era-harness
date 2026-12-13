/**
 * Reference manual snapshot tests.
 *
 * The value of this library is recall: a name looked up with or without its
 * `#`/`@` prefix must land on the same page, and the output must stay small
 * enough to paste into a context window.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  REFERENCE_ENTRIES,
  REFERENCE_ENTRY_COUNT,
  REFERENCE_NAME_COUNT,
  REFERENCE_SOURCE_SHA,
} from '../src/domain/reference/data/index.ts'
import {
  findReference,
  formatReferenceEntry,
  formatReferenceHits,
  listResolvableReferenceNames,
  searchReference,
} from '../src/domain/reference/query.ts'
import { CATALOG_NAME_LIMIT, formatReferenceCatalog, suggestReferenceNames } from '../src/tools/reference.ts'

test('snapshot counts match the vendored metadata', () => {
  assert.equal(REFERENCE_ENTRIES.length, REFERENCE_ENTRY_COUNT)
  assert.equal(REFERENCE_ENTRY_COUNT, 404)
  assert.equal(REFERENCE_NAME_COUNT, 725)
  assert.match(REFERENCE_SOURCE_SHA, /^[0-9a-f]{40}$/)
  const names = new Set(REFERENCE_ENTRIES.flatMap(entry => entry.names))
  assert.equal(names.size, REFERENCE_NAME_COUNT)
})

test('names resolve case-insensitively with or without prefix', () => {
  for (const query of ['LOCALSIZE', 'localsize', '#LOCALSIZE', ' LocalSize ']) {
    const found = findReference(REFERENCE_ENTRIES, query)
    assert.ok(found, query)
    assert.equal(found.name, '#LOCALSIZE')
  }
  assert.equal(findReference(REFERENCE_ENTRIES, 'SETCOLOR')?.entry.id, 'SETCOLOR')
  assert.equal(findReference(REFERENCE_ENTRIES, '#DIM')?.entry.id, 'Emuera/function#DIM')
  assert.equal(findReference(REFERENCE_ENTRIES, 'NO_SUCH_COMMAND_XYZ'), undefined)
})

test('example-code tokens do not steal a lookup', () => {
  // 上游 names 把示例里的 PRINTFORML 挂到了 ARRAYMSORT/FINDCHARA/RANDOMIZE/VAR/VARSIZE 上；
  // 它必须落到 PRINT 页，而不是第一个撞上的示例页。
  for (const query of ['PRINTFORML', 'PRINTFORM', 'PRINTV', 'PRINTFORMS']) {
    const found = findReference(REFERENCE_ENTRIES, query)
    assert.ok(found, query)
    assert.equal(found.entry.id, 'PRINT', query)
  }
  // 完全没有权威归属的示例记号宁可查不到，也不能解释成错误页面。
  for (const query of ['ARRAY1', 'ARRAY2', 'X']) {
    assert.equal(findReference(REFERENCE_ENTRIES, query), undefined, query)
  }
})

test('one page never floods a search result', () => {
  const hits = searchReference(REFERENCE_ENTRIES, 'PRINT', 8)
  assert.ok(hits.length > 0)
  assert.ok(hits.length <= 8)
  const perPage = new Map<string, number>()
  for (const hit of hits) perPage.set(hit.entry.id, (perPage.get(hit.entry.id) ?? 0) + 1)
  for (const [id, count] of perPage) assert.ok(count <= 2, `${id} appears ${count} times`)
})

test('a Chinese keyword still hits body text', () => {
  const hits = searchReference(REFERENCE_ENTRIES, '颜色', 5)
  assert.ok(hits.length > 0)
  assert.ok(hits.some(hit => hit.field === 'body'))
  assert.match(formatReferenceHits(hits, '颜色'), /颜色/)
})

test('an entry renders under the size budget', () => {
  const found = findReference(REFERENCE_ENTRIES, 'SETCOLOR')
  assert.ok(found)
  const text = formatReferenceEntry(found.entry)
  assert.ok(text.length <= 4200, `${text.length} chars`)
  assert.match(text, /SETCOLOR/)
})

test('misses and catalogs stay bounded', () => {
  const empty = formatReferenceHits([], '没有这个')
  assert.match(empty, /没有|无/)
  assert.match(empty, /era_search_reference|era_reference/)

  // 未命中建议不能把查询自身当「相近名字」，也不该拿示例记号凑数。
  const suggestions = suggestReferenceNames('ARRAY1')
  assert.ok(suggestions.length > 0)
  assert.ok(suggestions.every(name => name !== 'ARRAY1'))
  assert.ok(suggestions.includes('ARRAYMSORT'))
  assert.deepEqual(suggestReferenceNames('NO_SUCH_COMMAND_XYZ'), [])

  const catalog = formatReferenceCatalog()
  assert.match(catalog, /404 条/)
  assert.match(catalog, new RegExp(`可解析 \\d+ 个名字（原始索引 ${REFERENCE_NAME_COUNT}`))
  assert.match(catalog, new RegExp(`前 ${CATALOG_NAME_LIMIT}`))
  assert.ok(catalog.length < 6000, `${catalog.length} chars`)
  const resolvable = listResolvableReferenceNames(REFERENCE_ENTRIES)
  assert.ok(resolvable.length > 650 && resolvable.length <= REFERENCE_NAME_COUNT, String(resolvable.length))
})
