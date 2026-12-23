import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { Config } from '../src/config.ts'
import { buildControlCommand, resolveEngine } from '../src/tools/game.ts'

function config(overrides: Partial<Config> = {}): Config {
  return {
    gameRoot: '',
    identity: 'self',
    personaRoots: [],
    requireWriteApproval: true,
    maxBytes: 262144,
    maxLogBytes: 4194304,
    globalMemory: true,
    ...overrides,
  }
}

let scratch: string

before(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'era-game-tool-'))
})

after(async () => {
  await rm(scratch, { recursive: true, force: true })
})

/** Create one isolated folder and fill it with stub engine files. */
async function scaffold(name: string, files: readonly string[] = []): Promise<string> {
  const dir = join(scratch, name)
  await mkdir(dir, { recursive: true })
  for (const file of files) await writeFile(join(dir, file), 'stub')
  return dir
}

describe('resolveEngine', () => {
  test('falls back to the session workspace when gameRoot is empty', async () => {
    const workspace = await scaffold('workspace-engine', ['Emuera_skiaV17.2_x64.exe'])
    const engine = await resolveEngine(config(), undefined, workspace)
    assert.equal(engine.fileName, 'Emuera_skiaV17.2_x64.exe')
  })

  test('prefers the configured gameRoot over the session workspace', async () => {
    const configured = await scaffold('configured', ['Emuera_skiaV16.1_x64.exe'])
    const workspace = await scaffold('workspace-newer', ['Emuera_skiaV17.2_x64.exe'])
    const engine = await resolveEngine(config({ gameRoot: configured }), undefined, workspace)
    assert.equal(engine.fileName, 'Emuera_skiaV16.1_x64.exe')
  })

  test('reports both ways out when the workspace has no engine', async () => {
    const workspace = await scaffold('workspace-empty')
    await assert.rejects(
      () => resolveEngine(config(), undefined, workspace),
      (error: unknown) => {
        const text = String((error as Error).message)
        assert.match(text, /两条出路/)
        assert.match(text, /工作区/)
        assert.match(text, /gameRoot/)
        assert.match(text, /会话工作区/)
        return true
      },
    )
  })

  test('reports both ways out when neither gameRoot nor workspace is available', async () => {
    await assert.rejects(
      () => resolveEngine(config(), undefined, undefined),
      (error: unknown) => {
        const text = String((error as Error).message)
        assert.match(text, /两条出路/)
        assert.match(text, /gameRoot/)
        assert.match(text, /工作区/)
        return true
      },
    )
  })
})

describe('buildControlCommand', () => {
  test('maps read-only screen/state/buttons/log commands', () => {
    assert.deepEqual(buildControlCommand('screen', {}), { cmd: 'screen' })
    assert.deepEqual(buildControlCommand('screen', { lines: 40 }), { cmd: 'screen', lines: 40 })
    assert.deepEqual(buildControlCommand('state', {}), { cmd: 'state' })
    assert.deepEqual(buildControlCommand('buttons', {}), { cmd: 'buttons' })
    assert.deepEqual(buildControlCommand('log', {}), { cmd: 'log' })
    assert.deepEqual(buildControlCommand('log', { lines: 120, hideInfo: true }), { cmd: 'log', lines: 120, hideInfo: true })
  })

  test('maps interaction and debug commands with their typed arguments', () => {
    assert.deepEqual(buildControlCommand('input', { text: '开始' }), { cmd: 'input', text: '开始' })
    assert.deepEqual(buildControlCommand('click', { index: 2 }), { cmd: 'click', index: 2 })
    assert.deepEqual(buildControlCommand('key', { key: 'Enter' }), { cmd: 'key', key: 'Enter' })
    assert.deepEqual(buildControlCommand('debug', { expr: 'Var' }), { cmd: 'debug', expr: 'Var' })
  })

  test('rejects missing required fields and malformed indexes', () => {
    assert.throws(() => buildControlCommand('input', {}), /text/)
    assert.throws(() => buildControlCommand('click', { index: -1 }), /index/)
    assert.throws(() => buildControlCommand('debug', {}), /expr/)
  })

  test('rejects overlong free-text fields', () => {
    const tooLong = 'x'.repeat(501)
    assert.throws(() => buildControlCommand('debug', { expr: tooLong }), /500/)
  })

  test('rejects malformed optional line counts', () => {
    assert.throws(() => buildControlCommand('screen', { lines: 0 }), /lines/)
    assert.throws(() => buildControlCommand('log', { lines: 1501 }), /lines/)
  })

  test('rejects unknown actions before they reach the engine', () => {
    assert.throws(() => buildControlCommand('restart', {}), /不支持的控制动作/)
  })
})
