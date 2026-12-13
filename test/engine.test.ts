import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import {
  CliDebugSession,
  engineMajorVersion,
  listEngineCandidates,
  pickEngine,
  supportsCliDebug,
  type CliSpawnFn,
} from '../src/domain/engine/clidebug.ts'
import { activeSession, listSessions, registerSession, removeSession } from '../src/domain/engine/sessions.ts'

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
})
