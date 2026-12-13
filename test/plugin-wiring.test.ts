import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { apply } from '../src/index.ts'
import type { Config } from '../src/config.ts'

const config: Config = {
  gameRoot: '',
  identity: 'self',
  personaRoots: [],
  requireWriteApproval: true,
  maxBytes: 262_144,
  maxLogBytes: 4_194_304,
}

function fakeContext() {
  const tools: string[] = []
  const guards: unknown[] = []
  const events: string[] = []
  const ctx = {
    tools: {
      register: (tool: { name: string }) => tools.push(tool.name),
      guard: (guard: unknown) => guards.push(guard),
    },
    on: (event: string) => events.push(event),
  }
  return { ctx, tools, guards, events }
}

describe('plugin wiring', () => {
  test('registers all fifteen era tools and installs the policy hooks', () => {
    const fake = fakeContext()
    apply(fake.ctx as never, config)

    const actualTools = [...new Set(fake.tools)].sort()
    const expectedTools = [
      'era_identity',
      'era_knowledge',
      'era_list_backups',
      'era_log_diagnose',
      'era_profile',
      'era_read_erb',
      'era_reference',
      'era_search_knowledge',
      'era_search_reference',
      'era_symbols',
      'era_undo_edit',
      'era_edit_erb',
      'era_game_control',
      'era_game_start',
      'era_selftest',
    ].sort()
    assert.deepEqual(actualTools, expectedTools)
    assert.deepEqual(fake.events, ['tools/pre-execute'])
    assert.equal(fake.guards.length, 1)
  })
})
