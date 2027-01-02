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
  globalMemory: true,
}

function fakeContext() {
  const tools: string[] = []
  const guards: unknown[] = []
  const events: string[] = []
  const effects: Array<() => void> = []
  const skills: Array<{ name: string; content?: string }> = []
  const commands: Array<{ name: string }> = []
  const ctx = {
    tools: {
      register: (tool: { name: string }) => tools.push(tool.name),
      guard: (guard: unknown) => guards.push(guard),
    },
    on: (event: string) => events.push(event),
    effect: (execute: () => (() => void) | void) => {
      const disposer = execute()
      if (typeof disposer === 'function') effects.push(disposer)
      return () => {}
    },
    skills: { register: (skill: { name: string; content?: string }) => skills.push(skill) },
    commands: { register: (command: { name: string }) => commands.push(command) },
  }
  return { ctx, tools, guards, events, effects, skills, commands }
}

describe('plugin wiring', () => {
  test('registers all twenty-three era tools, the guide skill/command and policy hooks', () => {
    const fake = fakeContext()
    apply(fake.ctx as never, config)

    const actualTools = [...new Set(fake.tools)].sort()
    const expectedTools = [
      'era_guide',
      'era_identity',
      'era_kb_list',
      'era_kb_read',
      'era_kb_scaffold',
      'era_knowledge',
      'era_list_backups',
      'era_log_diagnose',
      'era_memory',
      'era_profile',
      'era_read_erb',
      'era_reference',
      'era_search_knowledge',
      'era_search_reference',
      'era_symbols',
      'era_undo_edit',
      'era_update_apply',
      'era_update_check',
      'era_update_rollback',
      'era_edit_erb',
      'era_game_control',
      'era_game_start',
      'era_selftest',
    ].sort()
    assert.deepEqual(actualTools, expectedTools)
    assert.deepEqual([...fake.events].sort(), ['agent/disposed', 'tools/pre-execute'])
    assert.equal(fake.guards.length, 1)
    assert.equal(fake.effects.length, 1)
    fake.effects[0]?.()
    assert.deepEqual(fake.skills.map(skill => skill.name), ['era-guide'])
    assert.deepEqual(fake.commands.map(command => command.name), ['era-help'])
  })
})
