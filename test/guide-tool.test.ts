/**
 * `era_guide` tool contract: list / read / search and readable failure paths.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Config } from '../src/config.ts'
import { GUIDE_ARTICLES } from '../src/guide/data/index.ts'
import { GUIDE_HELP_TEXT, GUIDE_SKILL_CONTENT, registerGuideCommand, registerGuideSkill } from '../src/guide/skill.ts'
import { registerGuideTools } from '../src/tools/guide.ts'

const config: Config = {
  gameRoot: '',
  identity: 'self',
  personaRoots: [],
  requireWriteApproval: true,
  maxBytes: 262_144,
  maxLogBytes: 4_194_304,
    globalMemory: true,
}

interface CapturedTool {
  name: string
  description: string
  execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
  output: { render: (args: Record<string, unknown>, value: Record<string, unknown>) => Array<{ type: string; text?: string }> }
}

function captureTool(): CapturedTool {
  const tools: CapturedTool[] = []
  const ctx = { tools: { register: (tool: CapturedTool) => tools.push(tool) } }
  registerGuideTools(ctx as never, config)
  assert.equal(tools.length, 1)
  return tools[0]!
}

describe('era_guide tool', () => {
  const tool = captureTool()

  test('registers under the expected name and has a helpful description', () => {
    assert.equal(tool.name, 'era_guide')
    assert.match(tool.description, /只读/)
    assert.match(tool.description, /口上/)
    assert.match(tool.description, /本体/)
  })

  test('no arguments lists every article', async () => {
    const value = await tool.execute({})
    assert.equal(value.ok, true)
    assert.equal(value.action, 'list')
    const items = value.items as Array<{ id: string; title: string; category: string; summary: string }>
    assert.equal(items.length, GUIDE_ARTICLES.length)
    assert.ok(items.some(item => item.category === 'kojo'))
    assert.ok(items.some(item => item.category === 'self'))
    const text = tool.output.render({}, value)[0]?.text ?? ''
    assert.match(text, /kojo-what-and-where/)
  })

  test('category filter and unknown category', async () => {
    const kojo = await tool.execute({ action: 'list', category: 'kojo' })
    assert.equal(kojo.ok, true)
    const items = kojo.items as Array<{ category: string }>
    assert.ok(items.length >= 6)
    assert.ok(items.every(item => item.category === 'kojo'))

    const bad = await tool.execute({ action: 'list', category: 'nope' })
    assert.equal(bad.ok, false)
    assert.match(String(bad.message), /未知 category/)
  })

  test('read by id returns the full article and readable text', async () => {
    const value = await tool.execute({ action: 'read', id: 'choose-mode' })
    assert.equal(value.ok, true)
    assert.equal(value.action, 'read')
    const article = value.article as { id: string; title: string; body: string; verified: string }
    assert.equal(article.id, 'choose-mode')
    assert.ok(article.body.length > 100)
    assert.ok(article.verified.length > 0)
    const text = tool.output.render({}, value)[0]?.text ?? ''
    assert.match(text, new RegExp(article.title))
    assert.match(text, /相关文章|核验/)
  })

  test('id without action implies read; unknown id is a readable failure with suggestions', async () => {
    const ok = await tool.execute({ id: 'faq-garbled-chinese' })
    assert.equal(ok.action, 'read')
    assert.equal(ok.ok, true)

    const missing = await tool.execute({ action: 'read', id: 'faq-garbled' })
    assert.equal(missing.ok, false)
    assert.match(String(missing.message), /没有 id/)
    assert.ok((missing.suggestions as string[]).includes('faq-garbled-chinese'))
    const text = tool.output.render({}, missing)[0]?.text ?? ''
    assert.match(text, /相近 id/)
  })

  test('read without id and unknown action are rejected readably', async () => {
    const noId = await tool.execute({ action: 'read' })
    assert.equal(noId.ok, false)
    assert.match(String(noId.message), /需要提供 id/)

    const badAction = await tool.execute({ action: 'delete' })
    assert.equal(badAction.ok, false)
    assert.match(String(badAction.message), /未知 action/)
  })

  test('query without action implies search; empty search and no hits are handled', async () => {
    const hits = await tool.execute({ query: '乱码' })
    assert.equal(hits.action, 'search')
    assert.equal(hits.ok, true)
    const results = hits.results as Array<{ kind: string; id: string; title: string; snippet: string }>
    assert.ok(results.some(hit => hit.id === 'faq-garbled-chinese'))
    const text = tool.output.render({}, hits)[0]?.text ?? ''
    assert.match(text, /faq-garbled-chinese/)

    const empty = await tool.execute({ action: 'search', query: '   ' })
    assert.equal(empty.ok, false)
    assert.match(String(empty.message), /需要提供 query/)

    const none = await tool.execute({ action: 'search', query: '绝对不存在zzzz' })
    assert.equal(none.ok, true)
    assert.deepEqual(none.results, [])
    assert.match(String(none.message), /没有找到/)
  })

  test('overlong id or query is rejected as an argument error', async () => {
    await assert.rejects(() => tool.execute({ id: 'x'.repeat(201) }), /at most 200/)
    await assert.rejects(() => tool.execute({ query: 'x'.repeat(201) }), /at most 200/)
  })
})

describe('era-guide skill and /era-help command', () => {
  test('skill registers as runtime with both surfaces and honest boundaries', () => {
    const registered: Array<Record<string, unknown>> = []
    const ok = registerGuideSkill({ skills: { register: (skill: Record<string, unknown>) => registered.push(skill) } })
    assert.equal(ok, true)
    assert.equal(registered.length, 1)
    const skill = registered[0]!
    assert.equal(skill.name, 'era-guide')
    assert.equal(skill.source, 'runtime')
    assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true })
    assert.match(String(skill.content), /不会修改任何文件/)
    assert.match(String(skill.content), /era_guide/)
    assert.ok(GUIDE_SKILL_CONTENT.includes('先查指南再回答'))
  })

  test('skill and command registration tolerate a context without those services', () => {
    assert.equal(registerGuideSkill({}), false)
    assert.equal(registerGuideCommand({}), false)
  })

  test('/era-help returns a static quick card without touching the model', () => {
    const registered: Array<{ name: string; handler: () => { kind: string; text: string } }> = []
    const ok = registerGuideCommand({ commands: { register: (command: (typeof registered)[number]) => registered.push(command) } })
    assert.equal(ok, true)
    assert.equal(registered[0]?.name, 'era-help')
    const result = registered[0]!.handler()
    assert.equal(result.kind, 'success')
    assert.equal(result.text, GUIDE_HELP_TEXT)
    assert.match(result.text, /三步开始/)
    assert.match(result.text, /era_guide/)
    assert.match(result.text, /指南/)
  })
})