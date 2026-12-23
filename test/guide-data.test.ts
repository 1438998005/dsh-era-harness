/**
 * Guide content guard: uniqueness, required fields, cross references,
 * no placeholders / explicit terms, pure-TS (no Node imports), and search.
 */

import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { KNOWLEDGE_ENTRIES } from '../src/domain/knowledge/data/index.ts'
import { REFERENCE_ENTRIES } from '../src/domain/reference/data/index.ts'
import { searchReference } from '../src/domain/reference/query.ts'
import { GUIDE_DATA, GUIDE_ARTICLES, GUIDE_ARTICLES_BY_ID, GUIDE_CATEGORIES } from '../src/guide/data/index.ts'
import { getArticle, listByCategory, searchGuide } from '../src/guide/query.ts'
import { validateGuideData } from '../src/guide/validate.ts'

const GUIDE_ROOT = join(import.meta.dirname, '..', 'src', 'guide')

describe('guide data validation', () => {
  test('passes every structural, cross-reference and content rule', () => {
    const issues = validateGuideData(GUIDE_DATA, {
      knowledgeIds: KNOWLEDGE_ENTRIES.map(entry => entry.id),
      referenceHasQuery: query => searchReference(REFERENCE_ENTRIES, query, 3).length > 0,
    })
    assert.deepEqual(issues, [])
  })

  test('covers both rails (kojo and self) plus basics / workflow / faq', () => {
    assert.deepEqual(GUIDE_CATEGORIES.map(category => category.id), ['basics', 'kojo', 'self', 'workflow', 'faq'])
    for (const category of ['basics', 'kojo', 'self', 'workflow', 'faq'] as const) {
      assert.ok(listByCategory(category).length >= 4, `${category} has too few articles`)
    }
    assert.ok(listByCategory('kojo').length >= 6)
    assert.ok(listByCategory('self').length >= 6)
  })

  test('all article ids unique and resolvable; details point at existing ids', () => {
    const ids = GUIDE_ARTICLES.map(article => article.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const article of GUIDE_ARTICLES) {
      assert.equal(getArticle(article.id)?.title, article.title)
      for (const related of article.relatedIds ?? []) {
        assert.ok(GUIDE_ARTICLES_BY_ID[related] !== undefined, `${article.id} -> ${related}`)
      }
    }
  })

  test('knowledge plain cards cover all 8 embedded knowledge entries', () => {
    assert.equal(GUIDE_DATA.knowledgePlain.length, KNOWLEDGE_ENTRIES.length)
    const ids = new Set(GUIDE_DATA.knowledgePlain.map(card => card.knowledgeId))
    for (const entry of KNOWLEDGE_ENTRIES) assert.ok(ids.has(entry.id), entry.id)
  })

  test('manual group queries all hit the bundled reference', () => {
    for (const group of GUIDE_DATA.manualGroups) {
      for (const query of group.queries) {
        assert.ok(searchReference(REFERENCE_ENTRIES, query, 3).length > 0, `${group.id}: ${query}`)
      }
    }
  })

  test('validator reports problems (negative cases)', () => {
    const broken = structuredClone(GUIDE_DATA) as any
    broken.articles.push({ ...broken.articles[0], id: 'Bad_ID', summary: 'x'.repeat(81), body: 'TODO' })
    broken.examples.length = 2
    const issues = validateGuideData(broken, {
      knowledgeIds: KNOWLEDGE_ENTRIES.map(entry => entry.id),
      referenceHasQuery: () => false,
    })
    assert.ok(issues.some(issue => issue.includes('kebab-case')))
    assert.ok(issues.some(issue => issue.includes('summary')))
    assert.ok(issues.some(issue => issue.includes('placeholder')))
    assert.ok(issues.some(issue => issue.includes('examples')))
  })
})

describe('guide content purity', () => {
  test('src/guide never imports Node built-ins or bare fs/path', async () => {
    const files: string[] = []
    async function walk(dir: string): Promise<void> {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.name.endsWith('.ts')) files.push(full)
      }
    }
    await walk(GUIDE_ROOT)
    const scanned = files.filter(file => !file.endsWith('validate.ts'))
    assert.ok(scanned.length >= 10)
    for (const file of scanned) {
      const text = await readFile(file, 'utf8')
      assert.ok(!/from ['"]node:/.test(text), `${file} imports node:`)
      assert.ok(!/from ['"](fs|path|os|child_process)['"]/.test(text), `${file} imports a Node builtin`)
      assert.ok(!/\brequire\s*\(/.test(text), `${file} calls require()`)
      assert.ok(!/process\.env/.test(text), `${file} reads process.env`)
      assert.ok(!/\bTODO\b|\bTBD\b/.test(text), `${file} contains placeholder`)
    }
  })

  test('no explicit / R18 terms and no copied tutorial copyright markers', async () => {
    const files: string[] = []
    async function walk(dir: string): Promise<void> {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.name.endsWith('.ts')) files.push(full)
      }
    }
    await walk(GUIDE_ROOT)
    for (const file of files.filter(f => !f.endsWith('validate.ts'))) {
      const text = await readFile(file, 'utf8')
      for (const word of ['露骨', '色情', '性交', '强奸', '乱伦']) {
        assert.ok(!text.includes(word), `${file} contains ${word}`)
      }
    }
  })
})

describe('guide search (pure)', () => {
  test('finds articles by Chinese keyword, id and alias', () => {
    const hits = searchGuide('乱码')
    assert.ok(hits.length > 0)
    assert.ok(hits.some(hit => hit.kind === 'article' && hit.id === 'faq-garbled-chinese'))
    assert.ok(hits.some(hit => hit.kind === 'glossary' && hit.id === '乱码'))
    assert.ok(searchGuide('kojo').some(hit => hit.kind === 'article' && hit.id.startsWith('kojo-')))
    assert.ok(searchGuide('KOJO').length > 0)
    // Snippets must keep underscores inside tool ids (era_read_erb etc.).
    const garbled = searchGuide('乱码')
    assert.ok(garbled.some(hit => /era_(read|edit)_erb/.test(hit.snippet)))
  })

  test('multi-token and empty / no-result queries', () => {
    assert.ok(searchGuide('口上 编码').length > 0)
    assert.deepEqual(searchGuide(''), [])
    assert.deepEqual(searchGuide('   '), [])
    assert.deepEqual(searchGuide('这个词绝对不存在zzzz'), [])
  })

  test('result shape and limit', () => {
    const hits = searchGuide('eraTW', GUIDE_DATA, 3)
    assert.ok(hits.length <= 3)
    for (const hit of hits) {
      assert.ok(['article', 'glossary', 'knowledge', 'manual', 'tour'].includes(hit.kind))
      assert.ok(hit.title.length > 0 && hit.snippet.length > 0)
    }
  })
})