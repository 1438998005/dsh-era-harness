/**
 * Policy tests: the identity gate asks instead of hard-denying, and the guard
 * keeps the project-root boundary monotonic.
 */

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, test } from 'node:test'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'
import type { Config } from '../src/config.ts'
import { evaluateEraScope, evaluateGameGate, evaluateWriteGate, isInsideRoot } from '../src/policy.ts'

const ROOT = resolve(process.platform === 'win32' ? 'C:/era-root' : '/era-root')
const SELF_FILE = join(ROOT, 'ERB', 'SYSTEM.ERB')
const PERSONA_FILE = join(ROOT, 'ERB', '口上・メッセージ関連', '個人口上', '001', 'A.ERB')
const OUTSIDE_FILE = join(ROOT, '..', 'other', 'A.ERB')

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

function askReason(decision: PreToolDecision | undefined): string {
  if (decision?.kind !== 'ask') throw new Error(`expected ask, got ${decision?.kind ?? 'undefined'}`)
  return decision.reason ?? ''
}

describe('evaluateWriteGate', () => {
  test('asks before a self-side write when approval is on', () => {
    const decision = evaluateWriteGate(exec('era_edit_erb', { path: SELF_FILE, startLine: 1, lineCount: 1, text: 'x' }), config())
    assert.equal(decision?.kind, 'ask')
    assert.match(askReason(decision), /写盘确认/)
    assert.match(askReason(decision), /本体侧/)
  })

  test('asks before a persona write from the self side and names the crossing', () => {
    const decision = evaluateWriteGate(exec('era_edit_erb', { path: PERSONA_FILE, text: 'x' }), config())
    assert.equal(decision?.kind, 'ask')
    assert.match(askReason(decision), /跨身份写入/)
    assert.match(askReason(decision), /口上侧/)
  })

  test('asks before a system write from the persona side', () => {
    const decision = evaluateWriteGate(
      exec('era_edit_erb', { path: SELF_FILE, text: 'x' }),
      config({ identity: 'persona' }),
    )
    assert.equal(decision?.kind, 'ask')
    assert.match(askReason(decision), /跨身份写入/)
  })

  test('does not ask when approval is off and the path is in scope', () => {
    assert.equal(
      evaluateWriteGate(exec('era_edit_erb', { path: SELF_FILE, text: 'x' }), config({ requireWriteApproval: false })),
      undefined,
    )
  })

  test('still asks on a cross-identity write when approval is off', () => {
    const decision = evaluateWriteGate(
      exec('era_edit_erb', { path: PERSONA_FILE, text: 'x' }),
      config({ requireWriteApproval: false }),
    )
    assert.equal(decision?.kind, 'ask')
  })

  test('unrestricted never asks inside the root', () => {
    for (const path of [SELF_FILE, PERSONA_FILE]) {
      assert.equal(
        evaluateWriteGate(exec('era_edit_erb', { path, text: 'x' }), config({ identity: 'unrestricted', requireWriteApproval: false })),
        undefined,
      )
    }
  })

  test('dryRun never asks, even across identities', () => {
    assert.equal(
      evaluateWriteGate(exec('era_edit_erb', { path: PERSONA_FILE, text: 'x', dryRun: true }), config()),
      undefined,
    )
  })

  test('ignores non-write tools and missing paths; auto-detects a root from ERB paths', () => {
    assert.equal(evaluateWriteGate(exec('era_read_erb', { path: PERSONA_FILE }), config()), undefined)
    assert.equal(evaluateWriteGate(exec('era_edit_erb', { text: 'x' }), config()), undefined)
    assert.equal(evaluateWriteGate(exec('era_edit_erb', { path: join(ROOT, 'other', 'A.ERB'), text: 'x' }), config({ gameRoot: '' })), undefined)
    assert.equal(
      evaluateWriteGate(exec('era_edit_erb', { path: PERSONA_FILE, text: 'x' }), config({ gameRoot: '' }))?.kind,
      'ask',
    )
  })

  test('includes the affected line range in the approval reason', () => {
    const decision = evaluateWriteGate(
      exec('era_edit_erb', { path: SELF_FILE, startLine: 7, lineCount: 2, text: 'x' }),
      config(),
    )
    const reason = askReason(decision)
    assert.match(reason, /行区间：7/)
    assert.match(reason, /2 行/)
  })

  test('gates era_undo_edit like a write', () => {
    const decision = evaluateWriteGate(exec('era_undo_edit', { path: PERSONA_FILE }), config())
    assert.equal(decision?.kind, 'ask')
    assert.match(askReason(decision), /跨身份写入/)
  })

  test('an extra dryRun field cannot bypass undo approval', () => {
    const decision = evaluateWriteGate(exec('era_undo_edit', { path: SELF_FILE, dryRun: true }), config())
    assert.equal(decision?.kind, 'ask')
  })

  test('leaves outside paths to the monotonic guard', () => {
    assert.equal(evaluateWriteGate(exec('era_edit_erb', { path: OUTSIDE_FILE, text: 'x' }), config()), undefined)
  })
})

describe('evaluateEraScope', () => {
  test('allows an era tool inside the root', () => {
    assert.equal(evaluateEraScope(exec('era_edit_erb', { path: SELF_FILE }), config()), undefined)
  })

  test('allows era_identity to classify an outside path', () => {
    assert.equal(evaluateEraScope(exec('era_identity', { path: OUTSIDE_FILE }), config()), undefined)
  })

  test('denies an era tool outside the root with a stable code', () => {
    const denial = evaluateEraScope(exec('era_read_erb', { path: OUTSIDE_FILE }), config())
    assert.match(String(denial?.reason), /project root/)
    assert.equal(denial?.info?.code, 'ERA_OUT_OF_SCOPE')
  })

  test('guards the era_profile root argument too', () => {
    const outsideRoot = join(ROOT, '..', 'other-project')
    const denial = evaluateEraScope(exec('era_profile', { root: outsideRoot }), config())
    assert.equal(denial?.info?.code, 'ERA_OUT_OF_SCOPE')
  })

  test('ignores non-era tools and unconfigured roots', () => {
    assert.equal(evaluateEraScope(exec('read_file', { path: OUTSIDE_FILE }), config()), undefined)
    assert.equal(evaluateEraScope(exec('era_read_erb', { path: OUTSIDE_FILE }), config({ gameRoot: '' })), undefined)
  })

  test('isInsideRoot rejects a sibling prefix and accepts a real child', () => {
    assert.equal(isInsideRoot(ROOT, join(ROOT, 'ERB', 'A.ERB')), true)
    assert.equal(isInsideRoot(ROOT, `${ROOT}-evil/ERB/A.ERB`), false)
    assert.equal(isInsideRoot(ROOT, join(ROOT, '..hidden', 'A.ERB')), true)
  })

  test('isInsideRoot follows a junction out of the root', async (t) => {
    const parent = await mkdtemp(join(tmpdir(), 'era-scope-'))
    const root = join(parent, 'project')
    const outside = join(parent, 'outside')
    try {
      await mkdir(join(root, 'ERB'), { recursive: true })
      await mkdir(outside, { recursive: true })
      const outsideFile = join(outside, 'A.ERB')
      await writeFile(outsideFile, 'A')
      try {
        await symlink(outside, join(root, 'ERB', 'link'), 'junction')
      } catch {
        t.skip('this Windows account cannot create junctions')
        return
      }
      assert.equal(isInsideRoot(root, join(root, 'ERB', 'link', 'A.ERB')), false)
      assert.equal(
        evaluateEraScope(exec('era_read_erb', { path: join(root, 'ERB', 'link', 'A.ERB') }), config({ gameRoot: root }))?.info?.code,
        'ERA_OUT_OF_SCOPE',
      )
    } finally {
      await rm(parent, { recursive: true, force: true })
    }
  })
})

describe('evaluateGameGate', () => {
  test('asks before starting an engine session and names the root', () => {
    const decision = evaluateGameGate(exec('era_game_start', { exe: 'Emuera.exe' }), config())
    assert.equal(decision?.kind, 'ask')
    assert.match(askReason(decision), /启动确认/)
    assert.match(askReason(decision), /可能读取工程文件/)
    assert.ok(askReason(decision).includes(ROOT))
    assert.match(askReason(decision), /来源：配置/)
  })

  test('names the session workspace when gameRoot is not configured', () => {
    const workspace = resolve(process.platform === 'win32' ? 'C:/era-workspace' : '/era-workspace')
    const decision = evaluateGameGate(exec('era_game_start', {}, workspace), config({ gameRoot: '' }))
    assert.equal(decision?.kind, 'ask')
    const reason = askReason(decision)
    assert.ok(reason.includes(workspace))
    assert.match(reason, /来源：会话工作区/)
    assert.match(reason, /gameRoot 未配置/)
  })

  test('still asks but warns when neither gameRoot nor workspace exists', () => {
    const decision = evaluateGameGate(exec('era_game_start', {}), config({ gameRoot: '' }))
    assert.equal(decision?.kind, 'ask')
    assert.match(askReason(decision), /两条出路/)
  })

  test('ignores the control tool and non-era tools', () => {
    assert.equal(evaluateGameGate(exec('era_game_control', { action: 'status' }), config()), undefined)
    assert.equal(evaluateGameGate(exec('read_file', {}), config()), undefined)
  })

  test('asks before a self-test and names the scenario, window and root', () => {
    const decision = evaluateGameGate(exec('era_selftest', { scenario: 'boot' }), config())
    const reason = askReason(decision)
    assert.match(reason, /boot 自测/)
    assert.match(reason, /隐藏/)
    assert.ok(reason.includes(ROOT))
  })

  test('asks for smoke only when progress is explicitly allowed', () => {
    assert.equal(evaluateGameGate(exec('era_selftest', { scenario: 'smoke' }), config()), undefined)
    const decision = evaluateGameGate(exec('era_selftest', { scenario: 'smoke', allowProgress: true }), config())
    const reason = askReason(decision)
    assert.match(reason, /推进剧情：允许/)
  })

  test('names isolation and compile baseline in the approval reason', () => {
    const smoke = askReason(evaluateGameGate(exec('era_selftest', { scenario: 'smoke', allowProgress: true }), config()))
    assert.match(smoke, /隔离副本：是/)
    assert.match(smoke, /真实工程只读/)

    const direct = askReason(evaluateGameGate(exec('era_selftest', { scenario: 'smoke', allowProgress: true, isolate: false }), config()))
    assert.match(direct, /隔离副本：否/)

    const compile = askReason(evaluateGameGate(exec('era_selftest', { scenario: 'compile' }), config()))
    assert.match(compile, /基线：auto/)
    assert.match(compile, /Lv1\/Lv2/)
  })

  test('guards an explicit engine path outside the root', () => {
    const denial = evaluateEraScope(exec('era_game_start', { exe: OUTSIDE_FILE }), config())
    assert.equal(denial?.info?.code, 'ERA_OUT_OF_SCOPE')
  })

  test('guards the era_selftest engine path the same way', () => {
    const denial = evaluateEraScope(exec('era_selftest', { scenario: 'boot', exe: OUTSIDE_FILE }), config())
    assert.equal(denial?.info?.code, 'ERA_OUT_OF_SCOPE')
    assert.equal(evaluateEraScope(exec('era_selftest', { scenario: 'boot', exe: 'Emuera.exe' }), config()), undefined)
  })

  test('allows an engine path inside the root', () => {
    assert.equal(evaluateEraScope(exec('era_game_start', { exe: 'Emuera.exe' }), config()), undefined)
  })
})
