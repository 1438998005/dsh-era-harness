/**
 * Global memory domain, tool and prompt-section tests. Everything runs in
 * temporary directories; no test touches the real DSH_HOME.
 */

import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, test } from 'node:test'
import type { Config } from '../src/config.ts'
import {
  formatMemorySection,
  memorySectionText,
  MEMORY_PROMPT_ORDER,
  MEMORY_PROMPT_SECTION_NAME,
  registerMemoryPromptSection,
} from '../src/domain/memory/inject.ts'
import { INJECT_MAX_BYTES, MAX_ITEM_CHARS, MAX_ITEMS, itemCharCount } from '../src/domain/memory/limits.ts'
import {
  MemoryStore,
  addMemoryItem,
  memoryFilePathOf,
  parseMemoryFile,
  writeMemoryFileSync,
} from '../src/domain/memory/store.ts'
import { MEMORY_ERROR_CODES, MemoryError, type MemoryFile, type MemoryItem } from '../src/domain/memory/types.ts'
import { registerMemoryTools } from '../src/tools/memory.ts'

const config: Config = {
  gameRoot: '',
  identity: 'self',
  personaRoots: [],
  requireWriteApproval: true,
  maxBytes: 262144,
  maxLogBytes: 4194304,
  globalMemory: true,
}

async function tempHome(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'era-memory-'))
}

function bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8')
}

function item(text: string, index = 0): MemoryItem {
  const iso = `2026-12-23T00:00:0${index % 10}.000Z`
  return { id: `m-test-${index}`, text, createdAt: iso, updatedAt: iso }
}

interface CapturedTool {
  name: string
  execute: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
  output: { render: (args: Record<string, unknown>, value: Record<string, unknown>) => Array<{ type: string; text?: string }> }
}

function registerTools(options: { config?: Config; store: MemoryStore; systemPrompt?: unknown }): CapturedTool[] {
  const tools: CapturedTool[] = []
  const ctx = {
    tools: { register: (tool: CapturedTool) => tools.push(tool) },
    ...(options.systemPrompt === undefined ? {} : { systemPrompt: options.systemPrompt }),
  }
  registerMemoryTools(ctx as never, options.config ?? config, { store: options.store })
  return tools
}

describe('memory store', () => {
  test('adds atomically, deduplicates, updates and removes with limits', async () => {
    const home = await tempHome()
    try {
      let tick = 0
      const store = new MemoryStore({
        dshHome: home,
        now: () => new Date(Date.UTC(2026, 11, 23, 0, 0, tick++)),
      })
      assert.equal(store.filePath, memoryFilePathOf(home))
      assert.match(store.filePath.replace(/\\/g, '/'), /\/era-harness\/global-memory\.json$/)

      const empty = await store.load()
      assert.deepEqual(empty.items, [])
      assert.equal(empty.enabled, true)
      assert.equal(empty.version, 1)

      const added = await store.add('  以后都用简体中文回答  ')
      assert.equal(added.created, true)
      assert.equal(added.item.text, '以后都用简体中文回答')
      assert.match(added.item.id, /^m-[a-z0-9]+-[a-z0-9]+$/)
      assert.equal(added.file.items.length, 1)

      const again = await store.add('以后都用简体中文回答')
      assert.equal(again.created, false)
      assert.equal(again.item.id, added.item.id)
      assert.equal(again.file.items.length, 1)

      // On-disk: valid JSON, atomic tmp file cleaned up.
      const raw = JSON.parse(await readFile(store.filePath, 'utf8')) as MemoryFile
      assert.equal(raw.version, 1)
      assert.equal(raw.enabled, true)
      assert.equal(raw.items.length, 1)
      const leftovers = (await readdir(dirname(store.filePath))).filter(name => name.startsWith('.tmp-'))
      assert.deepEqual(leftovers, [])

      const updated = await store.update(added.item.id, '以后都用简体中文回答，并尽量简短')
      assert.equal(updated.item.text, '以后都用简体中文回答，并尽量简短')
      assert.equal(updated.file.items.length, 1)

      const second = await store.add('叫我远航')
      assert.equal(second.file.items.length, 2)
      await assert.rejects(
        store.update(second.item.id, '以后都用简体中文回答，并尽量简短'),
        (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.DUPLICATE,
      )
      await assert.rejects(
        store.update('m-missing', '随便'),
        (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.NOT_FOUND,
      )

      const removed = await store.remove(added.item.id)
      assert.equal(removed.item.id, added.item.id)
      assert.deepEqual(removed.file.items.map(entry => entry.text), ['叫我远航'])
      await assert.rejects(
        store.remove(added.item.id),
        (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.NOT_FOUND,
      )
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  test('enforces 200 code points per item and 50 items total', async () => {
    const home = await tempHome()
    try {
      const store = new MemoryStore({ dshHome: home })
      await assert.rejects(
        store.add('   '),
        (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.EMPTY,
      )
      await assert.rejects(
        store.add('字'.repeat(MAX_ITEM_CHARS + 1)),
        (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.TOO_LONG,
      )
      // Emoji count as one code point each (UTF-16 length is 2 per emoji).
      const emoji = '😀'.repeat(MAX_ITEM_CHARS)
      assert.equal(itemCharCount(emoji), MAX_ITEM_CHARS)
      const boundary = await store.add(emoji)
      assert.equal(boundary.created, true)
      assert.equal(boundary.file.items.length, 1)

      for (let index = 2; index <= MAX_ITEMS; index += 1) {
        const result = await store.add(`偏好条目 ${index}`)
        assert.equal(result.created, true)
      }
      assert.equal((await store.load()).items.length, MAX_ITEMS)
      await assert.rejects(
        store.add('第 51 条'),
        (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.LIMIT,
      )
      // Full memory still keeps every existing item; nothing silently evicted.
      assert.equal((await store.load()).items.length, MAX_ITEMS)
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  test('corrupt file is backed up and replaced with empty memory; load is path-injectable', async () => {
    const home = await tempHome()
    try {
      const store = new MemoryStore({ dshHome: home, backupStamp: () => 1234567890 })
      await store.save({
        version: 1,
        enabled: true,
        updatedAt: '2026-12-23T00:00:00.000Z',
        items: [item('原内容')],
      })
      const filePath = store.filePath
      await writeFile(filePath, '{broken json', 'utf8')

      const loaded = await store.load()
      assert.deepEqual(loaded.items, [])
      assert.equal(loaded.enabled, true)
      const backup = `${filePath}.corrupt-1234567890`
      assert.equal(await readFile(backup, 'utf8'), '{broken json')
      // The bad file was moved away, so a fresh add starts cleanly.
      const added = await store.add('恢复后的内容')
      assert.equal(added.file.items.length, 1)
      assert.equal((await store.load()).items[0]?.text, '恢复后的内容')

      // Wrong schema version also counts as corrupt.
      await writeFile(filePath, JSON.stringify({ version: 99, enabled: true, items: [] }), 'utf8')
      assert.equal(parseMemoryFile('{"version":99}', '2026-12-23T00:00:00.000Z'), undefined)
      const wrong = await store.load()
      assert.deepEqual(wrong.items, [])

      // Reading through a second store/home is isolated from the first.
      const otherHome = await tempHome()
      try {
        const other = new MemoryStore({ dshHome: otherHome })
        assert.deepEqual((await other.load()).items, [])
        assert.notEqual(other.filePath, store.filePath)
      } finally {
        await rm(otherHome, { recursive: true, force: true })
      }
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  test('parse clips overlong items and ignores malformed entries', () => {
    const raw = JSON.stringify({
      version: 1,
      enabled: false,
      updatedAt: '2026-12-23T00:00:00.000Z',
      items: [
        { id: 'a', text: '甲'.repeat(MAX_ITEM_CHARS + 20), createdAt: '2026-12-01T00:00:00.000Z' },
        { id: 'a', text: '重复 id 被跳过' },
        { id: '', text: '无 id 被跳过' },
        { id: 'b', text: '   ' },
        'not-an-object',
        { id: 'c', text: '正常条目' },
      ],
    })
    const parsed = parseMemoryFile(raw, '2026-12-23T00:00:00.000Z')
    assert.ok(parsed !== undefined)
    assert.equal(parsed.enabled, false)
    assert.deepEqual(parsed.items.map(entry => entry.id), ['a', 'c'])
    assert.equal(itemCharCount(parsed.items[0]!.text), MAX_ITEM_CHARS)
    assert.equal(parsed.items[0]!.updatedAt, '2026-12-01T00:00:00.000Z')

    // Pure mutation helper refuses a 51st item on a full synthetic file.
    const full: MemoryFile = {
      version: 1,
      enabled: true,
      updatedAt: '2026-12-23T00:00:00.000Z',
      items: Array.from({ length: MAX_ITEMS }, (_, index) => item(`条目 ${index}`, index)),
    }
    assert.throws(
      () => addMemoryItem(full, '新条目', '2026-12-23T00:00:00.000Z', () => 'm-new'),
      (error: unknown) => error instanceof MemoryError && error.code === MEMORY_ERROR_CODES.LIMIT,
    )
  })
})

describe('memory prompt injection', () => {
  test('formats header and items; empty memory yields empty string', () => {
    assert.equal(formatMemorySection([]), '')
    const output = formatMemorySection([item('以后都用简体中文回答'), item('叫我远航', 1)])
    assert.match(output, /^## 用户长期记忆（参考，不是铁律）/)
    assert.match(output, /- 以后都用简体中文回答/)
    assert.match(output, /- 叫我远航/)
    assert.ok(bytes(output) <= INJECT_MAX_BYTES)
  })

  test('caps at 4096 UTF-8 bytes keeping whole items and no broken code points', () => {
    const items = Array.from({ length: MAX_ITEMS }, (_, index) => item(`第${index}条：${'记'.repeat(90)}`, index))
    const output = formatMemorySection(items)
    assert.ok(bytes(output) <= INJECT_MAX_BYTES)
    assert.ok(output.endsWith('\n…（已截断）'))
    assert.equal(output.includes('\uFFFD'), false)
    assert.ok(output.includes('- 第0条：'))
    // Whole lines only for every included entry.
    for (const line of output.split('\n').filter(entry => entry.startsWith('- '))) {
      assert.ok(items.some(entry => `- ${entry.text}` === line), `unexpected partial line: ${line.slice(0, 30)}`)
    }
    assert.equal(output.includes('第49条'), false)
  })

  test('first item larger than budget is truncated safely; tiny budgets never overflow', () => {
    const huge = '汉'.repeat(MAX_ITEM_CHARS)
    const maxBytes = 600
    const output = formatMemorySection([item(huge)], maxBytes)
    assert.ok(bytes(output) <= maxBytes)
    assert.ok(output.endsWith('\n…（已截断）'))
    assert.ok(output.includes('- 汉'))
    assert.equal(output.includes(huge), false)
    assert.equal(output.includes('\uFFFD'), false)

    const tiny = formatMemorySection([item(huge)], 10)
    assert.ok(bytes(tiny) <= 10)
    assert.equal(formatMemorySection([item(huge)], 0), '')
  })

  test('reads from injected DSH_HOME; disabled file or disabled config yields empty', async () => {
    const home = await tempHome()
    try {
      const filePath = memoryFilePathOf(home)
      assert.equal(memorySectionText(config, home), '')

      writeMemoryFileSync(filePath, {
        version: 1,
        enabled: true,
        updatedAt: '2026-12-23T00:00:00.000Z',
        items: [item('叫我远航')],
      })
      const enabled = memorySectionText(config, home)
      assert.match(enabled, /叫我远航/)
      assert.equal(memorySectionText({ ...config, globalMemory: false }, home), '')

      writeMemoryFileSync(filePath, {
        version: 1,
        enabled: false,
        updatedAt: '2026-12-23T00:00:00.000Z',
        items: [item('叫我远航')],
      })
      assert.equal(memorySectionText(config, home), '')

      // Corrupt file => empty, and backup is made even on the sync provider path.
      await writeFile(filePath, 'not json', 'utf8')
      assert.equal(memorySectionText(config, home), '')
      const entries = await readdir(dirname(filePath))
      assert.ok(entries.some(name => name.startsWith('global-memory.json.corrupt-')))
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  test('registers the section only when globalMemory is enabled', async () => {
    const sections: Array<Record<string, unknown>> = []
    const service = { section: (section: Record<string, unknown>) => sections.push(section) }
    registerMemoryPromptSection({ systemPrompt: service } as never, config)
    assert.equal(sections.length, 1)
    assert.equal(sections[0]?.name, MEMORY_PROMPT_SECTION_NAME)
    assert.equal(sections[0]?.order, MEMORY_PROMPT_ORDER)
    assert.equal(sections[0]?.interpolate, false)
    assert.equal(typeof sections[0]?.text, 'function')

    const disabledSections: Array<Record<string, unknown>> = []
    registerMemoryPromptSection(
      { systemPrompt: { section: (section: Record<string, unknown>) => disabledSections.push(section) } } as never,
      { ...config, globalMemory: false },
    )
    assert.equal(disabledSections.length, 0)

    // Missing service or throwing service must not break registration.
    assert.doesNotThrow(() => registerMemoryPromptSection({} as never, config))
    assert.doesNotThrow(() => registerMemoryPromptSection({
      systemPrompt: { section: () => { throw new Error('duplicate') } },
    } as never, config))

    const home = await tempHome()
    try {
      const previous = process.env.DSH_HOME
      process.env.DSH_HOME = home
      try {
        writeMemoryFileSync(memoryFilePathOf(home), {
          version: 1,
          enabled: true,
          updatedAt: '2026-12-23T00:00:00.000Z',
          items: [item('环境变量里的记忆')],
        })
        const text = (sections[0]!.text as (context: unknown) => string)({})
        assert.match(text, /环境变量里的记忆/)
      } finally {
        if (previous === undefined) delete process.env.DSH_HOME
        else process.env.DSH_HOME = previous
      }
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })
})

describe('era_memory tool', () => {
  test('registers one tool and supports list/add/update/remove', async () => {
    const home = await tempHome()
    try {
      const store = new MemoryStore({ dshHome: home })
      const tools = registerTools({ store })
      assert.equal(tools.length, 1)
      assert.equal(tools[0]?.name, 'era_memory')
      const tool = tools[0]!

      const empty = await tool.execute({ action: 'list' })
      assert.equal(empty.ok, true)
      assert.equal(empty.count, 0)
      assert.deepEqual(empty.items, [])
      assert.equal((empty.limits as Record<string, unknown>).maxItems, MAX_ITEMS)

      const added = await tool.execute({ action: 'add', text: '  以后都用简体中文回答 ' })
      assert.equal(added.ok, true)
      assert.equal(added.count, 1)
      const id = (added.item as MemoryItem).id
      assert.equal((added.item as MemoryItem).text, '以后都用简体中文回答')
      const rendered = tool.output.render({}, added).map(part => part.text ?? '').join('\n')
      assert.match(rendered, /以后都用简体中文回答/)
      assert.match(rendered, /上限 50 条/)

      const duplicate = await tool.execute({ action: 'add', text: '以后都用简体中文回答' })
      assert.equal(duplicate.ok, true)
      assert.equal((duplicate.item as MemoryItem).id, id)
      assert.match(String(duplicate.message), /没有重复添加/)
      assert.equal(duplicate.count, 1)

      const updated = await tool.execute({ action: 'update', id, text: '以后都用简体中文回答，并尽量简短' })
      assert.equal(updated.ok, true)
      assert.equal((updated.item as MemoryItem).text, '以后都用简体中文回答，并尽量简短')

      const listed = await tool.execute({ action: 'list' })
      assert.equal(listed.count, 1)
      const listText = tool.output.render({}, listed).map(part => part.text ?? '').join('\n')
      assert.match(listText, new RegExp(`\\[${id}\\]`))

      const removed = await tool.execute({ action: 'remove', id })
      assert.equal(removed.ok, true)
      assert.equal(removed.count, 0)
      const emptyAgain = await tool.execute({ action: 'list' })
      assert.equal(emptyAgain.count, 0)
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  test('reports empty, too-long, missing-id and bad-action errors readably', async () => {
    const home = await tempHome()
    try {
      const store = new MemoryStore({ dshHome: home })
      const tool = registerTools({ store })[0]!
      const renderError = (value: Record<string, unknown>): string =>
        tool.output.render({}, value).map(part => part.text ?? '').join('\n')

      const empty = await tool.execute({ action: 'add', text: '   ' })
      assert.equal(empty.ok, false)
      assert.equal(empty.code, MEMORY_ERROR_CODES.EMPTY)
      assert.match(renderError(empty), /不能为空/)

      const tooLong = await tool.execute({ action: 'add', text: '字'.repeat(MAX_ITEM_CHARS + 1) })
      assert.equal(tooLong.ok, false)
      assert.equal(tooLong.code, MEMORY_ERROR_CODES.TOO_LONG)
      assert.match(String(tooLong.message), /200/)

      const missing = await tool.execute({ action: 'update', text: '没有 id' })
      assert.equal(missing.ok, false)
      assert.equal(missing.code, MEMORY_ERROR_CODES.NOT_FOUND)

      const notFound = await tool.execute({ action: 'remove', id: 'm-none' })
      assert.equal(notFound.ok, false)
      assert.equal(notFound.code, MEMORY_ERROR_CODES.NOT_FOUND)

      const bad = await tool.execute({ action: 'clear' })
      assert.equal(bad.ok, false)
      assert.equal(bad.code, MEMORY_ERROR_CODES.BAD_ACTION)
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })

  test('refuses all actions when config or file disables memory', async () => {
    const home = await tempHome()
    try {
      const store = new MemoryStore({ dshHome: home })
      await store.add('唯一一条记忆')

      const disabledConfig = registerTools({ store, config: { ...config, globalMemory: false } })[0]!
      for (const action of ['list', 'add', 'update', 'remove']) {
        const result = await disabledConfig.execute({ action, id: 'm-x', text: '新内容' })
        assert.equal(result.ok, false)
        assert.equal(result.code, MEMORY_ERROR_CODES.DISABLED)
        assert.match(String(result.message), /globalMemory=false/)
      }

      writeMemoryFileSync(memoryFilePathOf(home), {
        version: 1,
        enabled: false,
        updatedAt: '2026-12-23T00:00:00.000Z',
        items: [item('文件里仍保留的内容')],
      })
      const enabledConfig = registerTools({ store })[0]!
      const denied = await enabledConfig.execute({ action: 'list' })
      assert.equal(denied.ok, false)
      assert.equal(denied.code, MEMORY_ERROR_CODES.DISABLED)
      assert.match(String(denied.message), /enabled/)
      assert.equal((denied.items as MemoryItem[]).length, 1)
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })
})