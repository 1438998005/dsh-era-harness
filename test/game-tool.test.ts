import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import type { Config } from '../src/config.ts'
import { CliDebugSession, type CliSpawnFn } from '../src/domain/engine/clidebug.ts'
import { registerSession, removeSession, type ActiveEraSession } from '../src/domain/engine/sessions.ts'
import {
  buildControlCommand,
  executeControlAction,
  findPendingEvent,
  normalizeBatchActions,
  readOutputDelta,
  registerGameTools,
  resolveEngine,
} from '../src/tools/game.ts'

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

type EngineHandler = (cmd: Record<string, unknown>) => Record<string, unknown> | 'timeout'

function fakeEngine(handlers: Record<string, EngineHandler>) {
  const writes: Array<Record<string, unknown>> = []
  const stdin = new EventEmitter() as EventEmitter & {
    destroyed: boolean
    writableEnded: boolean
    write: (chunk: string) => boolean
    destroy: () => void
  }
  const stdout = new EventEmitter()
  const stderr = new EventEmitter()
  const child = new EventEmitter() as unknown as import('node:child_process').ChildProcess
  const respond = (id: unknown, payload: Record<string, unknown>) => {
    stdout.emit('data', `${JSON.stringify({ type: 'result', id, ok: true, ...payload })}\n`)
  }
  stdin.destroyed = false
  stdin.writableEnded = false
  stdin.destroy = () => {}
  stdin.write = (chunk: string) => {
    const parsed = JSON.parse(chunk) as Record<string, unknown>
    writes.push(parsed)
    const handler = handlers[String(parsed.cmd)]
    if (handler !== undefined) {
      const outcome = handler(parsed)
      if (outcome !== 'timeout') setTimeout(() => respond(parsed.id, outcome), 0)
    }
    if (parsed.cmd === 'quit') setTimeout(() => child.emit('exit', 0), 0)
    return true
  }
  Object.assign(child, {
    pid: 4321,
    stdin,
    stdout,
    stderr,
    kill() {
      child.emit('exit', 0)
    },
  })
  const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], {
    spawnFn: (() => child) as unknown as CliSpawnFn,
  })
  const entry: ActiveEraSession = {
    jobId: 'job-1',
    agentId: 'agent-1',
    session,
    exePath: 'C:/fake/Emuera.exe',
    exeName: 'Emuera.exe',
    startedAt: Date.now(),
    lastControlSeq: session.eventSeq(),
    outputOffset: session.outputSources[0]?.read(0).nextOffset ?? 0,
  }
  const emitEvent = (event: Record<string, unknown>) => {
    stdout.emit('data', `${JSON.stringify(event)}\n`)
  }
  return { child, stdout, session, entry, writes, emitEvent }
}

describe('executeControlAction', () => {
  test('reads live state after an interactive action and reports moved', async () => {
    let stateCalls = 0
    const engine = fakeEngine({
      state: () => {
        stateCalls += 1
        return stateCalls === 1
          ? { state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }
          : { state: 'WaitInput', isWaitInput: true, inputType: 'StringValue' }
      },
      click: () => ({ ok: true }),
    })
    const result = await executeControlAction(engine.entry, 'click', { index: 0 }, { timeoutMs: 1_000, stateReadTimeoutMs: 200 })

    assert.equal(result.ok, true)
    assert.equal(result.settled, true)
    assert.equal(result.stateAfter?.moved, true)
    assert.equal(result.stateAfter?.waitingFor, 'WaitInput:StringValue')
    assert.equal(result.stateAfter?.alive, true)
    assert.match(result.resultSummary ?? '', /"ok":true/)
    assert.ok(engine.writes.some(cmd => cmd.cmd === 'click' && cmd.index === 0))
    engine.session.dispose()
  })

  test('degrades a command timeout to a live state read instead of throwing', async () => {
    const engine = fakeEngine({
      state: () => ({ state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }),
      click: () => 'timeout',
    })
    const result = await executeControlAction(engine.entry, 'click', { index: 1 }, { timeoutMs: 100, stateReadTimeoutMs: 150 })

    assert.equal(result.ok, true)
    assert.equal(result.timedOut, true)
    assert.equal(result.settled, false)
    assert.equal(result.stateAfter?.alive, true)
    assert.ok(result.notes.some(note => /超时/.test(note)))
    engine.session.dispose()
  })

  test('does not send an interaction while an unread wait event is pending', async () => {
    const engine = fakeEngine({
      state: () => ({ state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }),
      click: () => ({ ok: true }),
    })
    engine.emitEvent({ type: 'wait', state: 'WaitInput' })
    assert.equal(findPendingEvent(engine.session, engine.entry.lastControlSeq ?? 0)?.type, 'wait')

    const result = await executeControlAction(engine.entry, 'click', { index: 0 }, { timeoutMs: 1_000, checkPending: true })
    assert.equal(result.pending?.type, 'wait')
    assert.equal(result.settled, false)
    assert.equal(engine.writes.some(cmd => cmd.cmd === 'click'), false)

    // Once the pending event has been returned, the next call proceeds.
    const next = await executeControlAction(engine.entry, 'click', { index: 0 }, {
      timeoutMs: 1_000,
      checkPending: true,
      stateReadTimeoutMs: 200,
    })
    assert.equal(next.pending, undefined)
    assert.equal(engine.writes.some(cmd => cmd.cmd === 'click'), true)
    engine.session.dispose()
  })

  test('updates lastState on a state read and returns incremental output', async () => {
    const engine = fakeEngine({
      state: () => ({ state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }),
    })
    engine.emitEvent({ type: 'out', text: 'console line 1' })
    const read = await executeControlAction(engine.entry, 'state', {}, { timeoutMs: 1_000, stateReadTimeoutMs: 200 })
    assert.equal(read.ok, true)
    assert.equal(engine.entry.lastState?.state, 'WaitInput')
    const delta = readOutputDelta(engine.entry, 1_024)
    assert.equal(delta?.text, 'console line 1')
    assert.equal(readOutputDelta(engine.entry, 1_024), undefined)
    engine.session.dispose()
  })

  test('wraps read-command failures with the failure scene and keeps the error code', async () => {
    const engine = fakeEngine({ state: () => 'timeout' })
    await assert.rejects(
      () => executeControlAction(engine.entry, 'state', {}, { timeoutMs: 100 }),
      (error: unknown) => {
        const text = String((error as Error).message)
        assert.match(text, /ERA_ENGINE_COMMAND_TIMEOUT/)
        assert.match(text, /失败现场/)
        assert.match(text, /会话仍存活/)
        return true
      },
    )
    engine.session.dispose()
  })

  test('quit returns the log tail and working directory note', async () => {
    const engine = fakeEngine({})
    engine.emitEvent({ type: 'out', text: 'last words' })
    const result = await executeControlAction(engine.entry, 'quit', {}, { timeoutMs: 1_000 })
    assert.equal(result.ok, true)
    assert.match(result.logTail ?? '', /last words/)
    assert.ok(result.notes.some(note => /工作目录/.test(note)))
    assert.equal(engine.session.isExited(), true)
    engine.session.dispose()
  })
})

describe('normalizeBatchActions', () => {
  test('accepts valid batches and rejects malformed ones', () => {
    assert.equal(normalizeBatchActions(undefined), undefined)
    const batch = normalizeBatchActions([{ action: 'input', text: '1' }, { action: 'key', key: 'Enter' }])
    assert.equal(batch?.length, 2)
    assert.equal(batch?.[0]?.action, 'input')
    assert.throws(() => normalizeBatchActions('nope'), /数组/)
    assert.throws(() => normalizeBatchActions([]), /不能为空/)
    assert.throws(() => normalizeBatchActions(Array.from({ length: 11 }, () => ({ action: 'state' }))), /最多 10/)
    assert.throws(() => normalizeBatchActions([{}]), /缺少 action/)
    assert.throws(() => normalizeBatchActions([{ action: 'restart' }]), /不支持的控制动作/)
  })

  test('finds an unread wait event even after many newer events', () => {
    const engine = fakeEngine({})
    engine.emitEvent({ type: 'wait', state: 'WaitInput' })
    for (let index = 0; index < 55; index += 1) engine.emitEvent({ type: 'out', text: `line ${index}` })
    const pending = findPendingEvent(engine.session, 0)
    assert.equal(pending?.type, 'wait')
    engine.session.dispose()
  })
})

interface CapturedGameTool {
  name: string
  execute: (args: Record<string, unknown>, exec: Record<string, unknown>) => Promise<Record<string, unknown>>
  output: { render: (args: Record<string, unknown>, value: Record<string, unknown>) => Array<{ type: string; text?: string }> }
}

function captureGameTools(): CapturedGameTool[] {
  const tools: CapturedGameTool[] = []
  const ctx = {
    tools: { register: (tool: CapturedGameTool) => tools.push(tool) },
    on: () => {},
    effect: (execute: () => (() => void) | void) => {
      const disposer = execute()
      return typeof disposer === 'function' ? disposer : () => {}
    },
  }
  registerGameTools(ctx as never, config())
  return tools
}

describe('era_game_control tool', () => {
  const exec = { agent: { id: 'agent-1' } }

  test('runs an actions batch and reports each item note exactly once', async () => {
    const engine = fakeEngine({
      state: () => ({ state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }),
      click: () => ({ ok: true }),
    })
    registerSession(engine.entry)
    try {
      const control = captureGameTools().find(tool => tool.name === 'era_game_control')
      assert.ok(control)
      const value = await control.execute(
        { jobId: 'job-1', actions: [{ action: 'click', index: 0 }, { action: 'state' }] },
        exec,
      )
      assert.equal(value.action, 'batch')
      const results = value.results as Array<{ action: string; ok: boolean; notes: string[] }>
      assert.equal(results.length, 2)
      assert.equal(results[0]?.action, 'click')
      assert.equal(results[1]?.action, 'state')
      assert.ok(results[0]?.notes.some(note => /moved=false/.test(note)))
      const notes = (value.notes ?? []) as string[]
      assert.equal(notes.some(note => note.startsWith('click: ')), false)
      const text = control.output.render({}, value)[0]?.text ?? ''
      assert.equal((text.match(/stateAfter\.moved=false/g) ?? []).length, 1)
    } finally {
      removeSession('job-1')
    }
  })

  test('holds a whole batch when an unread wait event is pending', async () => {
    const engine = fakeEngine({
      state: () => ({ state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }),
      click: () => ({ ok: true }),
    })
    registerSession(engine.entry)
    try {
      engine.emitEvent({ type: 'wait', state: 'WaitInput' })
      const control = captureGameTools().find(tool => tool.name === 'era_game_control')
      assert.ok(control)
      const value = await control.execute(
        { jobId: 'job-1', actions: [{ action: 'click', index: 0 }, { action: 'state' }] },
        exec,
      )
      assert.equal(value.settled, false)
      assert.equal((value.pending as { type: string }).type, 'wait')
      assert.equal(value.results, undefined)
      assert.equal(engine.writes.some(cmd => cmd.cmd === 'click'), false)
    } finally {
      removeSession('job-1')
    }
  })
})
