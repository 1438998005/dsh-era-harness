/**
 * Client pure helpers: gate, draft prefill (never submits), storage fallback,
 * markdown parser, and the static purity scan over src/client.
 */

import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { isEraPreset, presetInfoOf, readSessionPreset, ERA_PRESET_IDS } from '../src/client/gate.ts'
import {
  claimOnboardingAutoOpen,
  isOnboardingVisible,
  resetOnboardingHostStateForTests,
  setOnboardingVisible,
  subscribeOnboardingVisible,
} from '../src/client/onboardingState.ts'
import { parseInline, parseMarkdown, stripMarkdown } from '../src/client/markdown.ts'
import { appendDraftText, applyDraft, buildExplainPrompt, type InputActionsLike } from '../src/client/prefill.ts'
import { color, ensureEraStyles } from '../src/client/styles.ts'
import {
  GUIDE_STORAGE_KEY,
  isForcedOpen,
  isOnboardingSettled,
  markOnboardingDismissed,
  markOnboardingDone,
  readLedger,
  reopenOnboarding,
  resetGuideStorageStateForTests,
  type StorageLike,
} from '../src/client/storage.ts'

const CLIENT_ROOT = join(import.meta.dirname, '..', 'src', 'client')

function memoryStorage(): StorageLike & { map: Map<string, string>; fail?: boolean } {
  const map = new Map<string, string>()
  return {
    map,
    getItem(key) { if (this.fail === true) throw new Error('blocked'); return map.get(key) ?? null },
    setItem(key, value) { if (this.fail === true) throw new Error('quota'); map.set(key, value) },
    removeItem(key) { map.delete(key) },
  }
}

describe('gate: only the three Era presets pass', () => {
  test('whitelist accepts era presets and nothing else', () => {
    assert.deepEqual([...ERA_PRESET_IDS], ['era', 'era-persona', 'era-unrestricted'])
    for (const id of ['era', 'era-persona', 'era-unrestricted']) assert.equal(isEraPreset(id), true)
    for (const id of ['standard', 'chat', 'era-', 'Era', '', undefined, null, 42, {}]) assert.equal(isEraPreset(id), false)
  })

  test('preset info maps identity and approval correctly', () => {
    assert.equal(presetInfoOf('era')?.identity, '本体侧')
    assert.equal(presetInfoOf('era')?.approval, '逐条确认')
    assert.equal(presetInfoOf('era-persona')?.identity, '口上侧')
    assert.equal(presetInfoOf('era-persona')?.approval, '逐条确认')
    assert.equal(presetInfoOf('era-unrestricted')?.identity, '权限全开')
    assert.equal(presetInfoOf('era-unrestricted')?.approval, '不逐条确认')
    assert.equal(presetInfoOf('standard'), undefined)
  })

  test('readSessionPreset reads projectionValues via useSessions and tolerates missing hooks', () => {
    const props = {
      sessionId: 's1',
      useSessions: (selector: (state: unknown) => unknown) => selector({ byId: { s1: { projectionValues: { agentPreset: 'era-persona' } } } }),
    }
    assert.equal(readSessionPreset(props), 'era-persona')
    assert.equal(readSessionPreset({ sessionId: 's1' }), undefined)
    assert.equal(readSessionPreset({}), undefined)
    assert.equal(readSessionPreset({ sessionId: 's1', useSessions: () => { throw new Error('boom') } }), undefined)
  })
})

describe('prefill: draft only, never submit', () => {
  test('explain prompt is conservative and names the article title', () => {
    const prompt = buildExplainPrompt('怎么选模式')
    assert.match(prompt, /请用更白话、一步一步地解释「怎么选模式」/)
    assert.match(prompt, /先不要修改任何文件/)
  })

  test('appendDraftText keeps existing draft and uses blank-line separator', () => {
    assert.equal(appendDraftText('', 'X'), 'X')
    assert.equal(appendDraftText('old', 'X'), 'old\n\nX')
    assert.equal(appendDraftText('old\n', 'X'), 'old\n\nX')
  })

  test('without chips uses setDraft and appends', () => {
    const calls: string[] = []
    const actions: InputActionsLike = {
      setDraft: (text: string) => calls.push('setDraft:' + text),
      captureInsertion: () => { calls.push('captureInsertion'); return { start: 0, end: 0, draftRev: 1 } },
      insertText: () => { calls.push('insertText'); return true },
      submit: () => { calls.push('submit') },
    }
    assert.equal(applyDraft(actions, { draft: 'HI', hasChips: false }, 'NEW'), true)
    assert.deepEqual(calls, ['setDraft:HI\n\nNEW'])
  })

  test('with chips inserts at captured span and still never submits', () => {
    const calls: string[] = []
    const span = { start: 2, end: 2, draftRev: 4 }
    const actions: InputActionsLike = {
      setDraft: () => { calls.push('setDraft') },
      captureInsertion: () => { calls.push('captureInsertion'); return span },
      insertText: (text: string, at: unknown) => { calls.push(`insertText:${text}@${JSON.stringify(at)}`); return true },
      submit: () => { calls.push('submit') },
    }
    assert.equal(applyDraft(actions, { draft: 'abc', hasChips: true }, 'NEW'), true)
    assert.deepEqual(calls, ['captureInsertion', `insertText:NEW@${JSON.stringify(span)}`])
  })

  test('with chips refuses setDraft fallback when insertText fails', () => {
    const calls: string[] = []
    const actions: InputActionsLike = {
      setDraft: (text: string) => calls.push('setDraft:' + text),
      captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
      insertText: () => { calls.push('insertText'); return false },
      submit: () => { calls.push('submit') },
    }
    assert.equal(applyDraft(actions, { draft: 'abc', hasChips: true }, 'NEW'), false)
    assert.deepEqual(calls, ['insertText'])
  })

  test('with chips never calls setDraft when insertion APIs are missing or throw', () => {
    const calls: string[] = []
    const setDraft = (text: string): void => { calls.push('setDraft:' + text) }
    assert.equal(applyDraft({ setDraft }, { draft: 'abc', hasChips: true }, 'NEW'), false)
    assert.equal(applyDraft({
      setDraft,
      captureInsertion: () => undefined,
      insertText: () => true,
    }, { draft: 'abc', hasChips: true }, 'NEW'), false)
    assert.equal(applyDraft({
      setDraft,
      captureInsertion: () => { throw new Error('stale') },
      insertText: () => true,
    }, { draft: 'abc', hasChips: true }, 'NEW'), false)
    assert.deepEqual(calls, [])
  })

  test('missing actions or empty text returns false without throwing', () => {
    assert.equal(applyDraft(undefined, { draft: '', hasChips: false }, 'X'), false)
    assert.equal(applyDraft({}, { draft: '', hasChips: false }, 'X'), false)
    assert.equal(applyDraft({ setDraft: () => {} }, { draft: '', hasChips: false }, ''), false)
  })
})

describe('storage ledger', () => {
  test('one-machine onboarding settles on done or dismissed', () => {
    resetGuideStorageStateForTests()
    const storage = memoryStorage()
    assert.equal(isOnboardingSettled(storage), false)
    markOnboardingDone(123, storage)
    assert.equal(isOnboardingSettled(storage), true)
    const ledger = readLedger(storage)
    assert.equal(ledger.onboardingDoneAt, 123)
    assert.equal(JSON.parse(storage.map.get(GUIDE_STORAGE_KEY) ?? '{}').onboardingDoneAt, 123)

    resetGuideStorageStateForTests()
    const s2 = memoryStorage()
    markOnboardingDismissed(456, s2)
    assert.equal(isOnboardingSettled(s2), true)
    assert.equal(readLedger(s2).dismissedAt, 456)
  })

  test('reopen forces the dialog without clearing the settled ledger', () => {
    resetGuideStorageStateForTests()
    const storage = memoryStorage()
    markOnboardingDone(1, storage)
    reopenOnboarding()
    assert.equal(isForcedOpen(), true)
    assert.equal(isOnboardingSettled(storage), false)
    markOnboardingDismissed(2, storage)
    assert.equal(isForcedOpen(), false)
    assert.equal(isOnboardingSettled(storage), true)
  })

  test('throwing storage and corrupt JSON fall back to memory without losing the settle', () => {
    resetGuideStorageStateForTests()
    const storage = memoryStorage()
    storage.fail = true
    assert.deepEqual(readLedger(storage), { version: 1 })
    markOnboardingDone(9, storage)
    assert.equal(isOnboardingSettled(storage), true)
    assert.equal(readLedger(storage).onboardingDoneAt, 9)

    resetGuideStorageStateForTests()
    const corrupt = memoryStorage()
    corrupt.map.set(GUIDE_STORAGE_KEY, '{not json')
    assert.deepEqual(readLedger(corrupt), { version: 1 })
    corrupt.map.set(GUIDE_STORAGE_KEY, JSON.stringify({ onboardingDoneAt: 'nope', dismissedAt: 77 }))
    assert.deepEqual(readLedger(corrupt), { version: 1, dismissedAt: 77 })
  })
})

describe('onboarding host state', () => {
  test('auto-open is claimed once per page life and visibility notifies subscribers', () => {
    resetOnboardingHostStateForTests()
    assert.equal(isOnboardingVisible(), false)
    assert.equal(claimOnboardingAutoOpen(), true)
    assert.equal(claimOnboardingAutoOpen(), false)
    let notifications = 0
    const unsubscribe = subscribeOnboardingVisible(() => { notifications += 1 })
    setOnboardingVisible(true)
    assert.equal(isOnboardingVisible(), true)
    setOnboardingVisible(true)
    assert.equal(notifications, 1)
    setOnboardingVisible(false)
    assert.equal(notifications, 2)
    unsubscribe()
    setOnboardingVisible(true)
    assert.equal(notifications, 2)
    resetOnboardingHostStateForTests()
    assert.equal(claimOnboardingAutoOpen(), true)
  })
})

describe('markdown parser', () => {
  test('parses headings, lists, code, quote, table, hr and paragraphs', () => {
    const md = [
      '# Title',
      '',
      'Hello **bold** and `code`.',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '```erb',
      'PRINTL hi',
      '```',
      '',
      '> note',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '---',
    ].join('\n')
    const blocks = parseMarkdown(md)
    const types = blocks.map(block => block.type)
    assert.deepEqual(types, ['heading', 'paragraph', 'list', 'list', 'code', 'quote', 'table', 'hr'])
    assert.deepEqual(blocks[2], { type: 'list', ordered: false, items: ['one', 'two'] })
    assert.deepEqual(blocks[3], { type: 'list', ordered: true, items: ['first', 'second'] })
    assert.deepEqual(blocks[4], { type: 'code', language: 'erb', code: 'PRINTL hi' })
    assert.deepEqual(blocks[6], { type: 'table', header: ['A', 'B'], rows: [['1', '2']] })
  })

  test('inline spans handle bold and code and plain text', () => {
    assert.deepEqual(parseInline('a **b** `c` d'), [
      { type: 'text', text: 'a ' },
      { type: 'bold', text: 'b' },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'c' },
      { type: 'text', text: ' d' },
    ])
    assert.deepEqual(parseInline('plain'), [{ type: 'text', text: 'plain' }])
    assert.equal(stripMarkdown('# T\n\n- a\n- b'), 'T\na；b')
  })

  test('all bundled article bodies parse into blocks without throwing', async () => {
    const { GUIDE_ARTICLES } = await import('../src/guide/data/index.ts')
    for (const article of GUIDE_ARTICLES) {
      const blocks = parseMarkdown(article.body)
      assert.ok(blocks.length > 0, article.id)
      assert.ok(stripMarkdown(article.body).length > 20, article.id)
    }
  })
})

describe('client design tokens', () => {
  test('primary button pairs host primary fill with primary foreground via --era-*', () => {
    assert.match(color.brand, /^var\(--era-primary-bg,/)
    assert.match(color.brand, /--dsw-alias-button-primary-fill/)
    assert.match(color.brandText, /^var\(--era-primary-fg,/)
    assert.match(color.brandText, /--dsw-alias-label-primary-foreground/)
    assert.ok(!color.brandText.includes('--dsw-alias-label-on-color'), 'on-color is white in dark theme; should not be primary ink')
    assert.match(color.brandHover, /--dsw-alias-button-primary-hover/)
    assert.match(color.accent, /^var\(--era-accent,/)
    assert.match(color.accent, /--dsw-alias-state-business-primary/)
    assert.match(color.accentInk, /^var\(--era-accent-ink,/)
  })

  test('ensureEraStyles is safe outside a browser document', async () => {
    assert.equal(typeof (globalThis as { document?: unknown }).document, 'undefined')
    assert.doesNotThrow(() => { ensureEraStyles() })
    const source = await readFile(join(CLIENT_ROOT, 'styles.ts'), 'utf8')
    assert.match(source, /data-variant="primary"\]\s*\{[^}]*background:\s*var\(--era-primary-bg\)/s)
    assert.match(source, /color:\s*var\(--era-primary-fg\)/)
    assert.match(source, /@container \(max-width: 560px\)/)
    assert.match(source, /\.era-workspace-content > \* \{ flex-shrink: 0; \}/)
  })
})

describe('client purity static scan', () => {
  test('src/client has no node builtin imports and no forbidden slot registrations', async () => {
    const files: string[] = []
    async function walk(dir: string): Promise<void> {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.name.endsWith('.ts')) files.push(full)
      }
    }
    await walk(CLIENT_ROOT)
    assert.ok(files.length >= 6)
    const forbidden = ['settings.' + 'section', 'settings.' + 'onboarding', 'action-' + 'cards']
    for (const file of files) {
      const text = await readFile(file, 'utf8')
      assert.ok(!/from ['"]node:/.test(text), `${file} imports node:`)
      assert.ok(!/from ['"](fs|path|os|child_process)['"]/.test(text), `${file} imports a Node builtin`)
      assert.ok(!/\brequire\s*\(/.test(text), `${file} calls require()`)
      for (const token of forbidden) {
        // The only allowed occurrence is inside the split-string tripwire constant in dsh.ts.
        const withoutTripwire = text.replace(/settings\.' \+ 'section/g, '').replace(/settings\.' \+ 'onboarding/g, '').replace(/action-' \+ 'cards/g, '')
        assert.ok(!withoutTripwire.includes(token), `${file} mentions forbidden slot ${token}`)
      }
    }
  })
})