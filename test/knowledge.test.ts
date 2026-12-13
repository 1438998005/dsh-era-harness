/**
 * Knowledge base snapshot tests.
 *
 * Eight entries, but they are the ones a wrong edit action depends on:
 * encoding, update/merge, 口上, structure, flow, OBJ, migration, syntax.
 */

import assert from 'node:assert/strict'
import test from 'node:test'
import { KNOWLEDGE_ENTRIES, KNOWLEDGE_ENTRY_COUNT, KNOWLEDGE_SNAPSHOT_AT } from '../src/domain/knowledge/data/index.ts'
import {
  findKnowledge,
  formatKnowledgeEntry,
  formatKnowledgeHits,
  listKnowledgeSummaries,
  searchKnowledge,
} from '../src/domain/knowledge/query.ts'
import { formatKnowledgeCatalog } from '../src/tools/knowledge.ts'

test('the snapshot has eight unique entries', () => {
  assert.equal(KNOWLEDGE_ENTRIES.length, KNOWLEDGE_ENTRY_COUNT)
  assert.equal(KNOWLEDGE_ENTRY_COUNT, 8)
  assert.match(KNOWLEDGE_SNAPSHOT_AT, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(new Set(KNOWLEDGE_ENTRIES.map(entry => entry.id)).size, 8)
})

test('an encoding symptom lands on the encoding entry first', () => {
  const hits = searchKnowledge(KNOWLEDGE_ENTRIES, '乱码', 3)
  assert.ok(hits.length > 0)
  assert.equal(hits[0]?.entry.id, 'interpreter-encoding-discipline')
  assert.match(formatKnowledgeHits(hits, '乱码'), /乱码/)
})

test('ids resolve exactly and unknown ids miss', () => {
  const entry = findKnowledge(KNOWLEDGE_ENTRIES, 'update-merge-gates')
  assert.ok(entry)
  assert.equal(entry.domain, 'update')
  assert.ok(entry.rules.length > 0)
  assert.equal(findKnowledge(KNOWLEDGE_ENTRIES, 'no-such-entry'), undefined)
})

test('every entry renders under the size budget', () => {
  for (const entry of KNOWLEDGE_ENTRIES) {
    const text = formatKnowledgeEntry(entry)
    assert.ok(text.length <= 4600, `${entry.id} renders ${text.length} chars`)
    assert.match(text, /summary|摘要|规则|铁律/)
  }
})

test('the catalog lists all eight ids and stays small', () => {
  const rows = listKnowledgeSummaries(KNOWLEDGE_ENTRIES)
  assert.equal(rows.length, 8)
  const catalog = formatKnowledgeCatalog()
  for (const row of rows) assert.match(catalog, new RegExp(row.id))
  assert.ok(catalog.length < 3000, `${catalog.length} chars`)
  assert.match(catalog, /era_reference/)
})

test('an empty query is not a hit', () => {
  assert.deepEqual(searchKnowledge(KNOWLEDGE_ENTRIES, '   ', 8), [])
})
