import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import {
  CliDebugSession,
  engineMajorVersion,
  eventSeqOf,
  listEngineCandidates,
  pickEngine,
  supportsCliDebug,
  type CliSpawnFn,
} from '../src/domain/engine/clidebug.ts'
import {
  activeSession,
  countSessionsForAgent,
  listSessions,
  registerSession,
  removeSession,
  resolveSession,
  sessionsOwnedBy,
  stopAllSessions,
  stopSessionsForAgent,
} from '../src/domain/engine/sessions.ts'

let root: string

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-era-engine-'))
})

after(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('engine discovery', () => {
  test('finds Emuera executables, ignores noise, and prefers the newer version', async () => {
    await writeFile(join(root, 'Emuera_skiaV16.1_x64.exe'), 'old')
    await writeFile(join(root, 'Emuera_skiaV17.2_x64.exe'), 'new')
    await writeFile(join(root, 'Emuera.vshost.exe'), 'noise')
    const candidates = await listEngineCandidates(root)
    assert.equal(candidates.length, 2)
    assert.equal(candidates[0]?.fileName, 'Emuera_skiaV17.2_x64.exe')
    assert.equal(candidates[0]?.majorVersion, 17)
  })

  test('pickEngine matches exact path, exact name, and a unique fragment', async () => {
    const candidates = await listEngineCandidates(root)
    assert.equal(pickEngine(candidates, 'Emuera_skiaV17.2_x64.exe')?.fileName, 'Emuera_skiaV17.2_x64.exe')
    assert.equal(pickEngine(candidates, 'V16')?.fileName, 'Emuera_skiaV16.1_x64.exe')
    assert.equal(pickEngine(candidates), candidates[0])
  })

  test('reports the CliDebug version floor', () => {
    assert.equal(supportsCliDebug('Emuera_skiaV14.9.exe'), false)
    assert.equal(supportsCliDebug('Emuera_skiaV17.2.exe'), true)
    assert.equal(engineMajorVersion('xV17.2.exe'), 17)
  })
})

function fakeChild() {
  const stdin = new EventEmitter() as EventEmitter & { write(): boolean; destroy(): void }
  stdin.write = () => true
  stdin.destroy = () => {}
  const stdout = new EventEmitter()
  const stderr = new EventEmitter()
  const child = new EventEmitter() as unknown as import('node:child_process').ChildProcess
  Object.assign(child, {
    pid: 4321,
    stdin,
    stdout,
    stderr,
    kill() {
      child.emit('exit', 0)
    },
  })
  return child
}

describe('CliDebugSession protocol', () => {
  test('pairs requests, retains events, and exposes output sources', async () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', ['--CliDebug'], {
      spawnFn: (() => child) as unknown as CliSpawnFn,
    })

    setTimeout(() => {
      child.stdout?.emit('data', '{"type":"hello","protocol":1,"version":"test"}\n')
    }, 20)
    await session.waitHello(1_000)
    assert.equal(session.getHello()?.version, 'test')

    const resultPromise = session.request({ cmd: 'debug', expr: 'TRUE' }, 1_000)
    setTimeout(() => {
      child.stdout?.emit('data', '{"type":"out","text":"console line"}\n')
      child.stdout?.emit('data', '{"type":"result","id":1,"ok":true,"value":42}\n')
    }, 20)
    const result = await resultPromise
    assert.equal(result.ok, true)
    assert.equal(session.snapshotEvents(10).length, 2)

    const stdoutSource = session.outputSources[0]
    const read = stdoutSource?.read(0)
    assert.equal(read?.text, 'console line')
    assert.equal(session.recentOutput(1024), 'console line')

    await session.quit(100)
    assert.equal(session.isExited(), true)
    session.dispose()
  })

  test('honors output offsets and keeps the retained tail under the byte cap', async () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    setTimeout(() => child.stdout?.emit('data', '{"type":"hello","protocol":1}\n'), 20)
    await session.waitHello(1_000)

    child.stdout?.emit('data', '{"type":"out","text":"alpha-line"}\n')
    child.stdout?.emit('data', '{"type":"out","text":"beta-line"}\n')
    const source = session.outputSources[0]
    const firstRead = source?.read(0)
    assert.equal(firstRead?.text, 'alpha-line\nbeta-line')

    child.stdout?.emit('data', '{"type":"out","text":"gamma-line"}\n')
    const secondRead = source?.read(firstRead?.nextOffset ?? 0)
    assert.equal(secondRead?.text, 'gamma-line')

    assert.equal(session.recentOutput(12), '…\ngamma-line')
    session.dispose()
  })

  test('keeps a partial frame out of the retained ring until its newline', () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    child.stdout?.emit('data', '{"type":"out","text":"split ')
    child.stdout?.emit('data', 'line"}\n')
    const read = session.outputSources[0]?.read(0)
    assert.equal(read?.text, 'split line')
    assert.equal(session.snapshotEvents(10).length, 1)
    session.dispose()
  })

  test('fails fast when the child exits before hello', async () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    setTimeout(() => child.emit('exit', 1), 20)
    await assert.rejects(() => session.waitHello(200), /进程在握手前退出/)
    session.dispose()
  })

  test('assigns monotonic event sequence numbers and waits only after an epoch', async () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    child.stdout?.emit('data', '{"type":"hello","protocol":1}\n{"type":"wait","state":"Old"}\n')

    const events = session.snapshotEvents(10)
    assert.equal(events.length, 2)
    assert.equal(eventSeqOf(events[0]!), 1)
    assert.equal(eventSeqOf(events[1]!), 2)
    assert.equal(session.eventSeq(), 2)
    assert.equal(session.eventsAfter(1, 10).length, 1)

    const epoch = session.eventSeq()
    // The stale buffered wait must not satisfy a wait started after this epoch.
    assert.equal(await session.waitForEventAfter(event => event.type === 'wait', epoch, 20), undefined)

    const next = session.waitForEventAfter(event => event.type === 'wait', epoch, 500)
    setTimeout(() => child.stdout?.emit('data', '{"type":"wait","state":"New"}\n'), 10)
    const fresh = await next
    assert.equal(fresh?.state, 'New')
    assert.equal(eventSeqOf(fresh!), 3)
    session.dispose()
  })

  test('refuses to send when stdin is closed or the child exited', () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    ;(child.stdin as unknown as { destroyed: boolean }).destroyed = true
    assert.throws(() => session.send({ cmd: 'state' }), /输入通道/)
    ;(child.stdin as unknown as { destroyed: boolean }).destroyed = false
    child.emit('exit', 0)
    assert.throws(() => session.send({ cmd: 'state' }), /输入通道/)
    session.dispose()
  })

  test('keeps a bounded stderr tail and bounds an unterminated stdout line', () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    child.stderr?.emit('data', 'first stderr\nsecond stderr\n')
    assert.equal(session.recentStderr(1_024), '[stderr] first stderr\n[stderr] second stderr')
    assert.match(session.recentStderr(20), /second stderr/)

    child.stdout?.emit('data', 'x'.repeat(1_048_600))
    const read = session.outputSources[0]?.read(0)
    assert.match(read?.text ?? '', /已截断并保留末尾 1000 字符/)
    assert.equal((read?.text ?? '').endsWith('x'.repeat(1_000)), true)
    session.dispose()
  })

  test('dispose kills a live child instead of only detaching listeners', () => {
    const child = fakeChild()
    let kills = 0
    ;(child as unknown as { kill(): boolean }).kill = () => {
      kills += 1
      child.emit('exit', 0)
      return true
    }
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    session.dispose()
    assert.equal(kills, 1)
    assert.equal(session.wasKilled(), true)
    assert.equal(session.isExited(), true)
  })

  test('resumes inside an unterminated line without re-emitting its head', () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    child.stdout?.emit('data', 'partial')
    const first = session.outputSources[0]?.read(0)
    assert.equal(first?.text, 'partial')
    child.stdout?.emit('data', ' more')
    const second = session.outputSources[0]?.read(first?.nextOffset ?? 0)
    assert.equal(second?.text, ' more')
    assert.equal(session.outputSources[0]?.read(second?.nextOffset ?? 0)?.text, '')
    session.dispose()
  })

  test('clips a single oversized line to the requested byte cap', () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    child.stdout?.emit('data', `${JSON.stringify({ type: 'out', text: 'y'.repeat(4_000) })}\n`)
    assert.equal(session.recentOutput(64), `…\n${'y'.repeat(64)}`)
    child.stderr?.emit('data', `${'z'.repeat(200)}\n`)
    assert.equal(session.recentStderr(32), `…\n${'z'.repeat(32)}`)
    session.dispose()
  })
})

describe('session registry', () => {
  test('registers, resolves by id, and removes on exit', async () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    registerSession({ jobId: 'job-test', session, exePath: 'C:/fake/Emuera.exe', exeName: 'Emuera.exe', startedAt: Date.now() })
    assert.equal(activeSession('job-test')?.exeName, 'Emuera.exe')
    assert.equal(listSessions().length, 1)
    removeSession('job-test')
    assert.equal(activeSession('job-test'), undefined)
  })

  test('resolves only sessions visible to the caller and lists ids on failure', async () => {
    const spawn = () => {
      const child = fakeChild()
      return CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    }
    registerSession({ jobId: 'a1', agentId: 'agent-a', session: spawn(), exePath: 'C:/fake/A1.exe', exeName: 'A1.exe', startedAt: Date.now() })
    registerSession({ jobId: 'a2', agentId: 'agent-a', session: spawn(), exePath: 'C:/fake/A2.exe', exeName: 'A2.exe', startedAt: Date.now() })
    registerSession({ jobId: 'b1', agentId: 'agent-b', session: spawn(), exePath: 'C:/fake/B1.exe', exeName: 'B1.exe', startedAt: Date.now() })

    const multiple = resolveSession('agent-a')
    assert.equal(multiple.ok, false)
    if (!multiple.ok) {
      assert.equal(multiple.reason, 'multiple')
      assert.deepEqual([...multiple.available].sort(), ['a1', 'a2'])
    }
    const forbidden = resolveSession('agent-a', 'b1')
    assert.equal(forbidden.ok, false)
    if (!forbidden.ok) {
      assert.equal(forbidden.reason, 'forbidden')
      assert.deepEqual([...forbidden.available].sort(), ['a1', 'a2'])
    }
    const singleB = resolveSession('agent-b')
    assert.equal(singleB.ok, true)
    if (singleB.ok) assert.equal(singleB.entry.jobId, 'b1')
    assert.equal(countSessionsForAgent('agent-a'), 2)
    assert.equal(sessionsOwnedBy('agent-a').length, 2)

    const stopped = stopSessionsForAgent('agent-a', 5)
    assert.deepEqual([...stopped].sort(), ['a1', 'a2'])
    assert.equal(countSessionsForAgent('agent-a'), 0)
    assert.equal(resolveSession('agent-a').ok, false)
    assert.equal(resolveSession('agent-b', 'b1').ok, true)
    assert.deepEqual(stopAllSessions(5), ['b1'])
    assert.equal(listSessions().length, 0)
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  test('keeps legacy unowned sessions visible to every agent', () => {
    const child = fakeChild()
    const session = CliDebugSession.spawn('C:/fake/Emuera.exe', [], { spawnFn: (() => child) as unknown as CliSpawnFn })
    registerSession({ jobId: 'legacy', session, exePath: 'C:/fake/L.exe', exeName: 'L.exe', startedAt: Date.now() })
    const resolution = resolveSession('agent-x')
    assert.equal(resolution.ok, true)
    if (resolution.ok) assert.equal(resolution.entry.jobId, 'legacy')
    removeSession('legacy')
  })
})
