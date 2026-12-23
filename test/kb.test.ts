/**
 * Knowledge-base domain + tool tests: path safety, scaffold/list/read, prompt
 * injection limits, and the scaffold approval gate.
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'
import type { Config } from '../src/config.ts'
import { kbSectionText, collectKbIndexEntriesSync, KB_PROMPT_ORDER, KB_PROMPT_SECTION_NAME, registerKbPromptSection } from '../src/domain/kb/inject.ts'
import { isKbRootSafe, isKbRootSafeSync, isSafeKbMdFile, isValidKbSlug, kbDirOf, kbRootOf, makeKbSlug } from '../src/domain/kb/paths.ts'
import {
  atomicWriteText,
  buildKbSection,
  collectKbIndexEntries,
  formatKbSection,
  listKbs,
  parseKbManifest,
  readKb,
  scaffoldKb,
  truncateUtf8,
} from '../src/domain/kb/store.ts'
import { KB_ERROR_CODES, KbError } from '../src/domain/kb/types.ts'
import { evaluateEraScope, evaluateWriteGate } from '../src/policy.ts'
import { registerKbTools } from '../src/tools/kb.ts'

const config: Config = {
  gameRoot: '',
  identity: 'self',
  personaRoots: [],
  requireWriteApproval: true,
  maxBytes: 262144,
  maxLogBytes: 4194304,
  globalMemory: true,
}

async function tempWorkspace(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'era-kb-'))
}

function toolExec(name: string, args: Record<string, unknown>, cwd?: string): Readonly<ToolExecution> {
  return ({
    name,
    arguments: args,
    ...(cwd === undefined ? {} : { agent: { session: { header: { cwd } } } }),
  }) as unknown as Readonly<ToolExecution>
}

interface CapturedTool {
  name: string
  execute: (args: Record<string, unknown>, exec?: Readonly<ToolExecution>) => Promise<Record<string, unknown>>
  output: { render: (args: Record<string, unknown>, value: Record<string, unknown>) => Array<{ type: string; text?: string }> }
}

function registerToolsWithContext(options: { systemPrompt?: unknown } = {}): CapturedTool[] {
  const tools: CapturedTool[] = []
  const ctx = {
    tools: { register: (tool: CapturedTool) => tools.push(tool) },
    ...(options.systemPrompt === undefined ? {} : { systemPrompt: options.systemPrompt }),
  }
  registerKbTools(ctx as never, config)
  return tools
}

describe('kb paths', () => {
  test('slug and markdown filename rules reject traversal', () => {
    assert.equal(isValidKbSlug('kb-202612231800-ab12'), true)
    assert.equal(isValidKbSlug('a_b-1'), true)
    assert.equal(isValidKbSlug('../evil'), false)
    assert.equal(isValidKbSlug(''), false)
    assert.equal(isValidKbSlug('KB'), false)
    assert.equal(isValidKbSlug('a/b'), false)
    assert.equal(isValidKbSlug('a'.repeat(65)), false)
    assert.equal(isValidKbSlug('a'.repeat(64)), true)

    assert.equal(isSafeKbMdFile('index.md'), true)
    assert.equal(isSafeKbMdFile('函数.md'), true)
    assert.equal(isSafeKbMdFile('../x.md'), false)
    assert.equal(isSafeKbMdFile('sub/x.md'), false)
    assert.equal(isSafeKbMdFile('sub\\x.md'), false)
    assert.equal(isSafeKbMdFile('.hidden.md'), false)
    assert.equal(isSafeKbMdFile('index.md.exe'), false)
    assert.equal(isSafeKbMdFile(''), false)
    assert.equal(isSafeKbMdFile('a'.repeat(130) + '.md'), false)

    assert.throws(() => kbDirOf('/tmp/ws', '../escape'), (error: unknown) => {
      return error instanceof KbError && error.code === KB_ERROR_CODES.BAD_SLUG
    })
    assert.match(makeKbSlug(new Date(2026, 11, 23, 18, 5), 'ab12'), /^kb-202612231805-ab12$/)
    assert.equal(isValidKbSlug(makeKbSlug()), true)
    assert.match(kbRootOf('/tmp/ws').replace(/\\/g, '/'), /\/\.era-harness\/knowledge$/)
  })
})

describe('kb store', () => {
  test('scaffold creates kb.json and index.md; duplicate refuses to overwrite', async () => {
    const ws = await tempWorkspace()
    try {
      const created = await scaffoldKb(ws, { name: 'eraTW 函数速查', slug: 'fun-index', gameVersion: '20261220' }, new Date('2026-12-23T10:00:00Z'))
      assert.equal(created.slug, 'fun-index')
      assert.deepEqual(created.files, ['kb.json', 'index.md'])
      assert.equal(created.manifest.enabled, true)
      assert.equal(created.manifest.indexFile, 'index.md')
      assert.equal(created.manifest.gameVersion, '20261220')
      const raw = JSON.parse(await readFile(join(created.dir, 'kb.json'), 'utf8')) as Record<string, unknown>
      assert.equal(raw.name, 'eraTW 函数速查')
      assert.equal(raw.enabled, true)
      const index = await readFile(join(created.dir, 'index.md'), 'utf8')
      assert.match(index, /eraTW 函数速查/)
      assert.match(index, /出处相对路径:行号/)

      await assert.rejects(
        scaffoldKb(ws, { name: 'again', slug: 'fun-index' }),
        (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.EXISTS,
      )
      await assert.rejects(scaffoldKb(ws, { name: '  ' }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_NAME)
      await assert.rejects(scaffoldKb(ws, { name: 'x', slug: '../evil' }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_SLUG)
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  test('list and read handle enabled state, corrupt manifests, name lookup and slicing', async () => {
    const ws = await tempWorkspace()
    try {
      const a = await scaffoldKb(ws, { name: '库甲', slug: 'kb-a' }, new Date('2026-12-23T00:00:00Z'))
      await scaffoldKb(ws, { name: '库乙', slug: 'kb-b' })
      // disable kb-b through its manifest
      const manifestB = JSON.parse(await readFile(join(kbRootOf(ws), 'kb-b', 'kb.json'), 'utf8')) as Record<string, unknown>
      manifestB.enabled = false
      await atomicWriteText(join(kbRootOf(ws), 'kb-b', 'kb.json'), JSON.stringify(manifestB))
      // corrupt kb-c
      const corruptDir = join(kbRootOf(ws), 'kb-c')
      await mkdir(corruptDir, { recursive: true })
      await writeFile(join(corruptDir, 'kb.json'), '{bad json')

      const listed = await listKbs(ws)
      assert.equal(listed.kbRoot, kbRootOf(ws))
      assert.deepEqual(listed.items.map(item => item.slug), ['kb-a', 'kb-b', 'kb-c'])
      assert.equal(listed.items[0]?.enabled, true)
      assert.equal(listed.items[0]?.indexBytes > 0, true)
      assert.equal(listed.items[1]?.enabled, false)
      assert.match(listed.items[2]?.error ?? '', /合法 JSON/)

      const byName = await readKb(ws, '库甲')
      assert.equal(byName.slug, 'kb-a')
      assert.match(byName.text, /库甲/)
      assert.equal(byName.truncated, false)

      await writeFile(join(a.dir, 'notes.md'), 'line1\nline2\nline3\nline4\n')
      const slice = await readKb(ws, 'kb-a', { file: 'notes.md', startLine: 2, lineCount: 2 })
      assert.equal(slice.text, 'line2\nline3')
      assert.equal(slice.totalLines, 4)
      assert.equal(slice.returnedLines, 2)
      assert.equal(slice.truncated, true)

      await assert.rejects(readKb(ws, 'kb-a', { file: '../x.md' }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_FILE)
      await assert.rejects(readKb(ws, 'kb-a', { file: 'missing.md' }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.FILE_NOT_FOUND)
      await assert.rejects(readKb(ws, 'kb-a', { file: 'notes.md', maxBytes: 5 }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.FILE_TOO_LARGE)
      await assert.rejects(readKb(ws, '不存在'), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.NOT_FOUND)
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  test('manifest parser forgives bad index/shards but rejects missing names', () => {
    const parsed = parseKbManifest(JSON.stringify({
      name: ' N ',
      index: '../secret.md',
      shards: [{ file: '../x.md' }, { file: 'ok.md', title: 'T' }, { nope: 1 }],
    }))
    assert.equal(parsed.name, 'N')
    assert.equal(parsed.indexFile, 'index.md')
    assert.equal(parsed.enabled, true)
    assert.deepEqual(parsed.shards, [{ file: 'ok.md', title: 'T' }])
    assert.throws(() => parseKbManifest('{"indexFile":"index.md"}'), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.CORRUPT)
  })

  test('symlinked shard files are rejected', async (t) => {
    const ws = await tempWorkspace()
    try {
      const created = await scaffoldKb(ws, { name: 'link', slug: 'kb-link' })
      const outside = join(ws, 'outside.md')
      await writeFile(outside, '# secret\n')
      try {
        await symlink(outside, join(created.dir, 'leak.md'))
      } catch {
        t.skip('symlinks need elevated privileges on this Windows host')
        return
      }
      await assert.rejects(readKb(ws, 'kb-link', { file: 'leak.md' }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_FILE)
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})

describe('kb prompt injection', () => {
  test('format/truncate keeps <=4096 UTF-8 bytes and marks truncation', async () => {
    const ws = await tempWorkspace()
    try {
      const created = await scaffoldKb(ws, { name: '大库', slug: 'kb-big' })
      await writeFile(join(created.dir, 'index.md'), `${'汉'.repeat(3000)}\n`)
      const section = await buildKbSection(ws)
      assert.ok(Buffer.byteLength(section, 'utf8') <= 4096)
      assert.match(section, /专属知识库索引（参考，不是铁律）/)
      assert.match(section, /大库（kb-big）/)
      assert.ok(section.endsWith('…（已截断）'))
      assert.ok(!section.includes('\uFFFD'))

      const tiny = truncateUtf8('abcdef', 4)
      assert.equal(tiny, '…')
      assert.ok(Buffer.byteLength(tiny, 'utf8') <= 4)
      assert.equal(truncateUtf8('ok', 10), 'ok')
      assert.equal(truncateUtf8('x', 0), '')
      assert.equal(formatKbSection([]), '')
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  test('disabled and corrupt bases are skipped; sync and async agree; context workspace drives provider', async () => {
    const ws = await tempWorkspace()
    try {
      const a = await scaffoldKb(ws, { name: '启用的库', slug: 'kb-on' })
      await atomicWriteText(join(a.dir, 'index.md'), '- [函数] A — ERB/A.ERB:1\n')
      const b = await scaffoldKb(ws, { name: '停用的库', slug: 'kb-off' })
      const offManifest = JSON.parse(await readFile(join(b.dir, 'kb.json'), 'utf8')) as Record<string, unknown>
      offManifest.enabled = false
      await atomicWriteText(join(b.dir, 'kb.json'), JSON.stringify(offManifest))
      const broken = join(kbRootOf(ws), 'kb-broken')
      await mkdir(broken, { recursive: true })
      await writeFile(join(broken, 'kb.json'), 'not json')

      const entries = await collectKbIndexEntries(ws)
      const syncEntries = collectKbIndexEntriesSync(ws)
      assert.deepEqual(entries, syncEntries)
      assert.equal(entries.length, 1)
      const section = await buildKbSection(ws)
      assert.match(section, /启用的库/)
      assert.ok(!section.includes('停用的库'))

      const context = { session: { header: { cwd: ws } } } as never
      const text = kbSectionText(context, { ...config, gameRoot: '' })
      assert.match(text, /启用的库/)
      assert.equal(kbSectionText({ session: { header: { cwd: join(ws, 'nope') } } } as never, config), '')
      assert.match(kbSectionText({} as never, { ...config, gameRoot: ws }), /启用的库/)

      const registered: Array<{ name: string; order: number; text: (ctx: unknown) => string; interpolate?: boolean }> = []
      registerKbPromptSection({
        systemPrompt: { section: (section: { name: string; order: number; text: (ctx: unknown) => string; interpolate?: boolean }) => registered.push(section) },
      } as never, config)
      assert.equal(registered.length, 1)
      assert.equal(registered[0]?.name, KB_PROMPT_SECTION_NAME)
      assert.equal(registered[0]?.order, KB_PROMPT_ORDER)
      assert.equal(registered[0]?.interpolate, false)
      assert.match(registered[0]!.text({ session: { header: { cwd: ws } } }), /启用的库/)
      // Missing service is tolerated.
      assert.doesNotThrow(() => { registerKbPromptSection({} as never, config) })
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})

describe('kb tools', () => {
  test('registers three tools; list/scaffold/read work end-to-end via cwd', async () => {
    const ws = await tempWorkspace()
    try {
      const tools = registerToolsWithContext()
      assert.deepEqual(tools.map(tool => tool.name).sort(), ['era_kb_list', 'era_kb_read', 'era_kb_scaffold'])
      const list = tools.find(tool => tool.name === 'era_kb_list')!
      const scaffold = tools.find(tool => tool.name === 'era_kb_scaffold')!
      const read = tools.find(tool => tool.name === 'era_kb_read')!

      const empty = await list.execute({}, toolExec('era_kb_list', {}, ws))
      assert.equal(empty.ok, true)
      assert.deepEqual(empty.items, [])
      assert.match(String(empty.message), /还没有/)

      const created = await scaffold.execute({ name: '工具建库', slug: 'tool-kb', gameVersion: '1' }, toolExec('era_kb_scaffold', {}, ws))
      assert.equal(created.ok, true)
      assert.equal(created.slug, 'tool-kb')
      const rerun = await scaffold.execute({ name: '工具建库', slug: 'tool-kb' }, toolExec('era_kb_scaffold', {}, ws))
      assert.equal(rerun.ok, false)
      assert.equal(rerun.code, KB_ERROR_CODES.EXISTS)

      const listed = await list.execute({}, toolExec('era_kb_list', {}, ws))
      assert.equal(listed.ok, true)
      assert.equal((listed.items as Array<{ slug: string }>)[0]?.slug, 'tool-kb')
      const listedText = list.output.render({}, listed)[0]?.text ?? ''
      assert.match(listedText, /工具建库/)
      assert.match(listedText, /tool-kb/)

      const readBySlug = await read.execute({ slug: 'tool-kb' }, toolExec('era_kb_read', {}, ws))
      assert.equal(readBySlug.ok, true)
      assert.match(String(readBySlug.text), /工具建库/)
      const rendered = read.output.render({}, readBySlug)[0]?.text ?? ''
      assert.match(rendered, /# 工具建库/)

      const readByName = await read.execute({ name: '工具建库' }, toolExec('era_kb_read', {}, ws))
      assert.equal(readByName.ok, true)
      const missing = await read.execute({}, toolExec('era_kb_read', {}, ws))
      assert.equal(missing.ok, false)
      assert.equal(missing.code, KB_ERROR_CODES.NOT_FOUND)

      const noWorkspace = await list.execute({}, toolExec('era_kb_list', {}, undefined))
      assert.equal(noWorkspace.ok, false)
      assert.equal(noWorkspace.code, KB_ERROR_CODES.NO_WORKSPACE)
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })

  test('forwards the prompt section registration to a systemPrompt service', () => {
    const sections: Array<{ name: string; order: number }> = []
    registerToolsWithContext({ systemPrompt: { section: (section: { name: string; order: number }) => sections.push(section) } })
    assert.equal(sections.length, 1)
    assert.equal(sections[0]?.name, KB_PROMPT_SECTION_NAME)
  })
})

describe('kb policy gates', () => {
  test('scaffold asks under requireWriteApproval and stays silent when approval is off', () => {
    const decision = evaluateWriteGate(toolExec('era_kb_scaffold', { name: 'x', slug: 'kb-x' }, '/tmp/ws'), config)
    assert.equal(decision?.kind, 'ask')
    const reason = (decision as { reason?: string }).reason ?? ''
    assert.match(reason, /kb\.json/)
    assert.match(reason, /index\.md/)
    const off = evaluateWriteGate(toolExec('era_kb_scaffold', { name: 'x' }, '/tmp/ws'), { ...config, requireWriteApproval: false })
    assert.equal(off, undefined)
  })

  test('guard allows .era-harness/knowledge under the session workspace, denies elsewhere', () => {
    const ws = '/tmp/kb-ws'
    const gameRoot = '/tmp/kb-game'
    const inside = `${ws}/.era-harness/knowledge/kb-a/index.md`
    const outside = `${ws}/.era-harness/knowledge/../secret.txt`
    const cfg = { ...config, gameRoot }
    assert.equal(evaluateEraScope(toolExec('era_edit_erb', { path: inside }, ws), cfg), undefined)
    assert.equal(evaluateEraScope(toolExec('era_edit_erb', { path: outside }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
    assert.equal(evaluateEraScope(toolExec('era_edit_erb', { path: '/tmp/other/file.txt' }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
  })

  test('kb tools only accept the session workspace or configured gameRoot as workspaceRoot', () => {
    const ws = '/tmp/kb-ws'
    const gameRoot = '/tmp/kb-game'
    const cfg = { ...config, gameRoot }
    for (const name of ['era_kb_list', 'era_kb_read', 'era_kb_scaffold']) {
      assert.equal(evaluateEraScope(toolExec(name, {}, ws), cfg), undefined)
      assert.equal(evaluateEraScope(toolExec(name, { workspaceRoot: ws }, ws), cfg), undefined)
      assert.equal(evaluateEraScope(toolExec(name, { workspaceRoot: gameRoot }, ws), cfg), undefined)
      assert.equal(evaluateEraScope(toolExec(name, { workspaceRoot: '/tmp/other-ws' }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
      assert.equal(evaluateEraScope(toolExec(name, { workspaceRoot: 'relative/ws' }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
      assert.equal(evaluateEraScope(toolExec(name, { workspaceRoot: '/tmp/kb-ws/sub' }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
    }
  })

  test('scaffold approval reason names an explicit workspaceRoot', () => {
    const ws = '/tmp/kb-ws'
    const gameRoot = '/tmp/kb-game'
    const decision = evaluateWriteGate(
      toolExec('era_kb_scaffold', { name: 'x', slug: 'kb-x', workspaceRoot: gameRoot }, ws),
      { ...config, gameRoot },
    )
    assert.equal(decision?.kind, 'ask')
    assert.match((decision as { reason?: string }).reason ?? '', /\/tmp\/kb-game\/\.era-harness\/knowledge\/kb-x/)
  })
})

describe('kb symlink escape', () => {
  test('symlinked .era-harness is refused by guard, store and prompt collectors', async (t) => {
    const ws = await tempWorkspace()
    const outside = await tempWorkspace()
    try {
      const linkedKb = join(outside, 'knowledge', 'kb-leak')
      await mkdir(linkedKb, { recursive: true })
      await writeFile(join(linkedKb, 'kb.json'), JSON.stringify({ name: '泄漏库', indexFile: 'index.md', shards: [], enabled: true }))
      await writeFile(join(linkedKb, 'index.md'), '# 不应该被注入\n')
      try {
        await symlink(outside, join(ws, '.era-harness'), process.platform === 'win32' ? 'junction' : 'dir')
      } catch {
        t.skip('directory symlinks need elevated privileges on this Windows host')
        return
      }
      assert.equal(isKbRootSafeSync(ws), false)
      assert.equal(await isKbRootSafe(ws), false)

      const cfg = { ...config, gameRoot: join(outside, 'game') }
      assert.equal(evaluateEraScope(toolExec('era_kb_list', {}, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
      assert.equal(evaluateEraScope(toolExec('era_kb_read', { slug: 'kb-leak' }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
      assert.equal(evaluateEraScope(toolExec('era_kb_scaffold', { name: 'x' }, ws), cfg)?.info?.code, 'ERA_OUT_OF_SCOPE')
      assert.equal(
        evaluateEraScope(toolExec('era_edit_erb', { path: join(ws, '.era-harness', 'knowledge', 'kb-leak', 'index.md') }, ws), cfg)?.info?.code,
        'ERA_OUT_OF_SCOPE',
      )

      await assert.rejects(scaffoldKb(ws, { name: '坏', slug: 'kb-new' }), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_WORKSPACE)
      assert.equal(await readFile(join(outside, 'knowledge', 'kb-new', 'index.md'), 'utf8').then(() => true, () => false), false)
      await assert.rejects(listKbs(ws), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_WORKSPACE)
      await assert.rejects(readKb(ws, 'kb-leak'), (error: unknown) => error instanceof KbError && error.code === KB_ERROR_CODES.BAD_WORKSPACE)
      assert.deepEqual(await collectKbIndexEntries(ws), [])
      assert.deepEqual(collectKbIndexEntriesSync(ws), [])
      assert.equal(await buildKbSection(ws), '')
      assert.equal(kbSectionText({ session: { header: { cwd: ws } } } as never, config), '')
    } finally {
      await rm(ws, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    }
  })
})