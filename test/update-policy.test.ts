/**
 * Updater policy tests: apply/rollback always ask (even with approval off),
 * dryRun/check never ask, and updater guard requires a resolvable game root.
 */

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'
import type { Config } from '../src/config.ts'
import { evaluateEraScope, evaluateWriteGate } from '../src/policy.ts'

const ROOT = 'C:/era-root'

function config(overrides: Partial<Config> = {}): Config {
  return {
    gameRoot: ROOT,
    identity: 'self',
    personaRoots: [],
    requireWriteApproval: true,
    maxBytes: 262144,
    maxLogBytes: 4194304,
    globalMemory: true,
    ...overrides,
  }
}

function exec(name: string, args: Record<string, unknown>, cwd?: string): Readonly<ToolExecution> {
  const base = { name, arguments: args }
  return (cwd === undefined
    ? base
    : { ...base, agent: { session: { header: { cwd } } } }) as unknown as Readonly<ToolExecution>
}

function reasonOf(decision: PreToolDecision | undefined): string {
  if (decision?.kind !== 'ask') throw new Error(`expected ask, got ${decision?.kind ?? 'undefined'}`)
  return decision.reason ?? ''
}

describe('updater approval gate', () => {
  test('era_update_apply always asks, even when requireWriteApproval is false', () => {
    for (const requireWriteApproval of [true, false]) {
      const decision = evaluateWriteGate(exec('era_update_apply', {}), config({ requireWriteApproval, identity: 'unrestricted' }))
      const reason = reasonOf(decision)
      assert.match(reason, /整批写盘确认/)
      assert.match(reason, /不受「写盘逐条确认」开关影响/)
      assert.match(reason, new RegExp(ROOT.replace(/[/\\]/g, '.')))
      assert.match(reason, /_备份\/update_backup_/)
      assert.match(reason, /拒绝则一个字节都不改/)
    }
  })

  test('apply reason mentions local source, resolutions and plan hash when provided', () => {
    const decision = evaluateWriteGate(
      exec('era_update_apply', {
        localPath: 'D:/upstream/eratw',
        expectedPlanHash: 'abc123',
        resolutions: { 'ERB/a.erb': 'theirs' },
      }),
      config(),
    )
    const reason = reasonOf(decision)
    assert.match(reason, /本地源：D:\/upstream\/eratw/)
    assert.match(reason, /冲突决议：已随调用传入/)
    assert.match(reason, /计划指纹：abc123/)
  })

  test('era_update_rollback always asks and names explicit or latest backup', () => {
    const explicit = evaluateWriteGate(
      exec('era_update_rollback', { backupDir: '_备份/update_backup_x' }),
      config({ requireWriteApproval: false }),
    )
    assert.match(reasonOf(explicit), /撤销一次 eraTW 更新/)
    assert.match(reasonOf(explicit), /_备份\/update_backup_x/)

    const latest = evaluateWriteGate(exec('era_update_rollback', {}), config({ requireWriteApproval: false }))
    assert.match(reasonOf(latest), /最近一次 _备份\/update_backup_\*/)
  })

  test('dryRun and read-only check never ask', () => {
    assert.equal(evaluateWriteGate(exec('era_update_apply', { dryRun: true }), config()), undefined)
    assert.equal(evaluateWriteGate(exec('era_update_apply', { dryRun: true }), config({ requireWriteApproval: false })), undefined)
    assert.equal(evaluateWriteGate(exec('era_update_rollback', { dryRun: true }), config()), undefined)
    assert.equal(evaluateWriteGate(exec('era_update_check', {}), config()), undefined)
    assert.equal(evaluateWriteGate(exec('era_update_check', { localPath: 'D:/upstream' }), config()), undefined)
  })

  test('gate asks even when gameRoot is unconfigured (root text explains how to fix)', () => {
    const decision = evaluateWriteGate(exec('era_update_apply', {}), config({ gameRoot: '', requireWriteApproval: false }))
    assert.match(reasonOf(decision), /未确定/)
    assert.match(reasonOf(decision), /配置 gameRoot/)
  })
})

describe('updater guard', () => {
  test('denies updater tools with ERA_UPDATE_NO_ROOT when neither gameRoot nor workspace exists', () => {
    for (const name of ['era_update_check', 'era_update_apply', 'era_update_rollback']) {
      const denial = evaluateEraScope(exec(name, {}), config({ gameRoot: '' }))
      assert.ok(denial !== undefined)
      assert.equal(denial.info?.code, 'ERA_UPDATE_NO_ROOT')
      assert.match(denial.reason, /game root/i)
    }
  })

  test('allows updater tools with a configured root or an absolute session workspace', () => {
    assert.equal(evaluateEraScope(exec('era_update_check', {}), config()), undefined)
    assert.equal(
      evaluateEraScope(exec('era_update_apply', { localPath: 'D:/anywhere/upstream' }, 'C:/era-root'), config({ gameRoot: '' })),
      undefined,
    )
    // Relative session workspace is ignored, matching resolveGameRoot.
    assert.equal(
      evaluateEraScope(exec('era_update_check', {}, 'relative/ws'), config({ gameRoot: '' }))?.info?.code,
      'ERA_UPDATE_NO_ROOT',
    )
  })

  test('updater tools do not bypass the scope guard for other tools', () => {
    const denial = evaluateEraScope(exec('era_read_erb', { path: 'C:/outside/A.ERB' }), config())
    assert.equal(denial?.info?.code, 'ERA_OUT_OF_SCOPE')
  })
})