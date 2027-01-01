/**
 * Client bundle contract: `lib/client.js` registers with the host module
 * loader, returns an `apply`, touches only whitelisted slots, and carries no
 * Node built-ins. Run `npm run build` before this test.
 */

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { GLOBAL_SLOT_NAMES, GUIDE_TAB_ID, GUIDE_TAB_KIND, SESSION_SLOT_NAMES } from '../src/client/dsh.ts'

const BUNDLE = join(import.meta.dirname, '..', 'lib', 'client.js')

interface LoadedRegistration {
  id: string
  factory: (require: (id: string) => unknown) => Record<string, unknown>
}

async function loadBundle(): Promise<{ registration: LoadedRegistration; exports: Record<string, unknown> }> {
  const source = await readFile(BUNDLE, 'utf8')
  const calls: LoadedRegistration[] = []
  const fakeWindow = {
    __ModuleLoader__: {
      load(registration: LoadedRegistration) { calls.push(registration) },
    },
  }
  const fn = new Function('window', `${source}\nreturn window.__ModuleLoader__;`)
  fn(fakeWindow)
  assert.equal(calls.length, 1)
  const registration = calls[0]!
  const reactStub = {
    createElement: (...args: unknown[]) => ({ $$element: args }),
  }
  const exports = registration.factory((id: string) => {
    if (id === 'react') return reactStub
    if (id === 'react-dom') return { createPortal: (node: unknown) => node }
    throw new Error(`unexpected host require: ${id}`)
  })
  return { registration, exports }
}

interface Recorded {
  slots: string[]
  sessionSlots: Array<{ name: string; id: string }>
  globalSlots: Array<{ name: string; key?: string; component?: unknown }>
  tabs: Array<{ id: string; kind: string; title: () => string }>
  opened: string[]
  disposed: number
}

function fakeContext(): { ctx: Record<string, unknown>; rec: Recorded } {
  const rec: Recorded = { slots: [], sessionSlots: [], globalSlots: [], tabs: [], opened: [], disposed: 0 }
  const ctx = {
    slots: {
      inject(name: string, register: () => unknown) {
        rec.slots.push(name)
        register()
        return () => { rec.disposed += 1 }
      },
      register(options: { name: string; id?: string; key?: string }, component: unknown) {
        if (options.name === 'sidebar.right.pane.tab' || (SESSION_SLOT_NAMES as readonly string[]).includes(options.name)) {
          rec.sessionSlots.push({ name: options.name, id: options.id ?? options.key ?? '' })
        } else {
          rec.globalSlots.push({ name: options.name, ...(options.key !== undefined ? { key: options.key } : {}), component })
        }
        return () => { rec.disposed += 1 }
      },
    },
    sidebarRightTabs: {
      register(definition: { id: string; kind: string; title: () => string }) {
        rec.tabs.push(definition)
        return () => { rec.disposed += 1 }
      },
    },
    sidebarRight: {
      openTab(kind: string) { rec.opened.push(kind); return undefined },
    },
  }
  return { ctx, rec }
}

describe('client bundle', () => {
  test('lib/client.js exists and is a loader registration for dsh-era-harness', async () => {
    assert.ok(existsSync(BUNDLE), 'run npm run build first')
    const { registration } = await loadBundle()
    assert.equal(registration.id, 'dsh-era-harness')
    const source = await readFile(BUNDLE, 'utf8')
    assert.ok(!/from ['"]node:/.test(source))
    assert.ok(!/require\(['"](fs|path|os|child_process|node:)/.test(source))
    assert.ok(!source.includes('__eraHarnessProbe'), 'probe code should be gone')
    // Skin layer shipped in the bundle (see test/theme.test.ts for the full contract).
    assert.ok(source.includes('data-era-skin'))
    assert.ok(source.includes('--era-primary-bg'))
    assert.ok(source.includes('dsh-era-harness.skin.v1'))
    assert.ok(source.includes('--era-accent-ink'))
    assert.ok(source.includes('reimu-night'))
    assert.ok(!source.includes('--dsw-alias-label-on-color'))
    assert.ok(!source.includes('--dsw-alias-brand-primary'))
  })

  test('apply registers the guide tab and only whitelisted session slots', async () => {
    const { exports } = await loadBundle()
    assert.equal(exports.name, 'dsh-era-harness-client')
    assert.equal(typeof exports.apply, 'function')
    const { ctx, rec } = fakeContext()
    ;(exports.apply as (ctx: unknown) => void)(ctx)

    assert.equal(rec.tabs.length, 1)
    assert.equal(rec.tabs[0]?.id, GUIDE_TAB_ID)
    assert.equal(rec.tabs[0]?.kind, GUIDE_TAB_KIND)
    assert.equal(rec.tabs[0]?.title(), 'Era 工作台')
    assert.ok(rec.sessionSlots.some(slot => slot.name === 'sidebar.right.pane.tab' && slot.id === GUIDE_TAB_ID))
    assert.ok(rec.sessionSlots.length >= 1)
    for (const slot of rec.sessionSlots) {
      assert.ok((SESSION_SLOT_NAMES as readonly string[]).includes(slot.name), `unexpected slot ${slot.name}`)
    }
    for (const slot of rec.globalSlots) {
      assert.ok((GLOBAL_SLOT_NAMES as readonly string[]).includes(slot.name), `unexpected global slot ${slot.name}`)
    }
    assert.deepEqual(rec.opened, [])
  })

  test('activation note renders only for this bundle package, including when packageName is missing', async () => {
    const { exports } = await loadBundle()
    const { ctx, rec } = fakeContext()
    ;(exports.apply as (ctx: unknown) => void)(ctx)
    const note = rec.globalSlots.find(slot => slot.name === 'plugins.bundle.activation')?.component as
      ((props: Record<string, unknown>) => unknown) | undefined
    assert.equal(typeof note, 'function')
    assert.equal(note!({}), null)
    assert.equal(note!({ packageName: 'another-plugin' }), null)
    const rendered = note!({ packageName: 'dsh-era-harness' })
    assert.ok(rendered !== null && rendered !== undefined)
    const source = await readFile(BUNDLE, 'utf8')
    assert.ok(source.includes('function __has(id)'), 'bundle module lookup must not use prototype-chain indexing')
  })
})