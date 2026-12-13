import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  buildHideWindowScript,
  encodePowerShell,
  hideMainWindow,
  parseHideWindowOutput,
  type PowerShellRunResult,
} from '../src/domain/engine/window.ts'

describe('window hide script', () => {
  test('enumerates every top-level window by PID instead of MainWindowHandle', () => {
    const script = buildHideWindowScript(1234, 5_000)
    assert.match(script, /\$targetPid = 1234/)
    assert.match(script, /EnumWindows/)
    assert.match(script, /GetWindowThreadProcessId/)
    assert.match(script, /ShowWindow\(\[IntPtr\]\$handle, 0\)/)
    assert.match(script, /IsWindowVisible/)
    assert.match(script, /COUNT:/)
    assert.match(script, /WINDOW:/)
  })

  test('round-trips through the UTF-16LE encoded command form', () => {
    const script = "Write-Output '中文'\n"
    const encoded = encodePowerShell(script)
    assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), script)
  })

  test('rejects a non-positive PID before building a script', () => {
    assert.throws(() => buildHideWindowScript(0), /positive integer/)
    assert.throws(() => buildHideWindowScript(-1), /positive integer/)
    assert.throws(() => buildHideWindowScript(1.5), /positive integer/)
  })
})

describe('parseHideWindowOutput', () => {
  test('reports success only when every discovered window is invisible', () => {
    const result = parseHideWindowOutput({
      code: 0,
      stdout: 'COUNT:2\nWINDOW:123:False\nWINDOW:456:False',
      stderr: '',
    })
    assert.equal(result.supported, true)
    assert.equal(result.hidden, true)
    assert.equal(result.windows, 2)
    assert.deepEqual(result.handles, [123, 456])
    assert.equal(result.reason, undefined)
  })

  test('reports a process that exited before a window appeared', () => {
    const result = parseHideWindowOutput({ code: 2, stdout: 'PROCESS_EXITED', stderr: '' })
    assert.equal(result.hidden, false)
    assert.equal(result.reason, 'process-exited')
  })

  test('reports no visible window and still-visible states', () => {
    const none = parseHideWindowOutput({ code: 3, stdout: 'NO_VISIBLE_WINDOW', stderr: '' })
    assert.equal(none.reason, 'no-visible-window')

    const still = parseHideWindowOutput({
      code: 4,
      stdout: 'COUNT:1\nWINDOW:123:True\nSTILL_VISIBLE:1',
      stderr: 'access denied',
    })
    assert.equal(still.hidden, false)
    assert.equal(still.reason, 'still-visible')
    assert.match(String(still.detail), /access denied/)
  })

  test('maps an unknown PowerShell failure', () => {
    const result = parseHideWindowOutput({ code: null, stdout: '', stderr: 'powershell.exe not found' })
    assert.equal(result.hidden, false)
    assert.equal(result.reason, 'powershell-failed')
    assert.match(String(result.detail), /not found/)
  })
})

describe('hideMainWindow', () => {
  test('passes the script to the injected runner and returns the parsed result', async () => {
    const calls: Array<{ script: string; timeoutMs: number }> = []
    const runner = async (script: string, timeoutMs: number): Promise<PowerShellRunResult> => {
      calls.push({ script, timeoutMs })
      return { code: 0, stdout: 'COUNT:1\nWINDOW:99:False', stderr: '' }
    }

    const result = await hideMainWindow(777, { runner, timeoutMs: 5_000, platform: 'win32' })
    assert.equal(result.hidden, true)
    assert.equal(calls.length, 1)
    assert.match(calls[0]?.script ?? '', /\$targetPid = 777/)
    assert.equal(calls[0]?.timeoutMs, 5_000)
  })

  test('is a no-op on non-Windows and does not call PowerShell', async () => {
    let called = false
    const runner = async (): Promise<PowerShellRunResult> => {
      called = true
      return { code: 0, stdout: 'COUNT:1\nWINDOW:1:False', stderr: '' }
    }

    const result = await hideMainWindow(1, { runner, platform: 'linux' })
    assert.equal(result.supported, false)
    assert.equal(result.hidden, false)
    assert.equal(result.reason, 'non-windows')
    assert.equal(called, false)
  })
})
