import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { CliDebugEvent } from '../src/domain/engine/clidebug.ts'
import {
  formatSelfTestReport,
  mulberry32,
  runSelfTest,
  type SelfTestBaselineOptions,
  type SelfTestOptions,
  type SelfTestSession,
} from '../src/domain/engine/selftest.ts'
import type { BaselineFile } from '../src/domain/engine/baseline.ts'

const LOG_OK = `# 环境信息
Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav17.2

# 日志

如果出现了错误，请根据目录下的报错指导文件进行报错
已记录 2335 个文件到懒加载索引表中
`

const LOG_FATAL = `# 环境信息
Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav17.2

# 日志

发生了预期以外的错误:1824+v24+EMv18+EEv56+Skiav17.2
Emuera停止运行
System.NullReferenceException:Object reference not set to an instance of an object.
`

function logWithWarnings(lines: string[]): string {
  return `# 环境信息
Emuera.NET SkiaSharp 1824+v24+EMv18+EEv56+Skiav17.2

# 日志

${lines.join('\n')}
`
}

class FakeSession implements SelfTestSession {
  readonly pid = 4321
  hello: { protocol?: number; version?: string } | undefined = { protocol: 1, version: 'test-1824' }
  events: CliDebugEvent[] = [{ type: 'ready' }]
  outputs: string[] = ['如果出现了错误，请根据目录下的报错指导文件进行报错', '已记录 2335 个文件到懒加载索引表中']
  requests: string[] = []
  exited = false
  exitCode: number | null | undefined
  killed = false
  private readonly handlers: Record<string, (cmd: Record<string, unknown>) => Record<string, unknown>>

  constructor(handlers: Record<string, (cmd: Record<string, unknown>) => Record<string, unknown>> = {}) {
    this.handlers = handlers
  }

  getHello(): { protocol?: number; version?: string } | undefined {
    return this.hello
  }

  async request(cmd: Record<string, unknown>, _timeoutMs?: number): Promise<CliDebugEvent> {
    if (this.exited) throw new Error('引擎已退出')
    const name = String(cmd.cmd)
    this.requests.push(name)
    const handler = this.handlers[name]
    if (!handler) throw new Error(`unexpected command: ${name}`)
    const result = { type: 'result', ok: true, ...handler(cmd) } as Record<string, unknown>
    if (result.ok === false) throw new Error(String(result.error ?? '命令失败'))
    return result as CliDebugEvent
  }

  async waitForEvent(predicate: (event: CliDebugEvent) => boolean, _timeoutMs: number): Promise<CliDebugEvent | undefined> {
    return this.events.find(predicate)
  }

  waitForEventAfter?: (
    predicate: (event: CliDebugEvent) => boolean,
    afterSeq: number,
    timeoutMs: number,
  ) => Promise<CliDebugEvent | undefined>

  recentOutput(_maxBytes: number): string {
    return this.outputs.join('\n')
  }

  isExited(): boolean {
    return this.exited
  }

  getExitCode(): number | null | undefined {
    return this.exitCode
  }

  wasKilled(): boolean {
    return this.killed
  }

  async quit(_graceMs?: number): Promise<void> {
    this.exited = true
    this.exitCode = 0
  }

  dispose(): void {}

  async waitForExit(): Promise<void> {
    while (!this.exited) await new Promise(resolve => setTimeout(resolve, 1))
  }
}

function bootHandlers(log = LOG_OK): Record<string, (cmd: Record<string, unknown>) => Record<string, unknown>> {
  return {
    state: () => ({ state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }),
    screen: () => ({ lines: ['标题', '开始游戏'] }),
    log: () => ({ log }),
  }
}

const BASE: SelfTestOptions = { scenario: 'boot' }

describe('runSelfTest boot', () => {
  test('passes when hello, ready, state, screen, log and clean exit all work', async () => {
    const session = new FakeSession(bootHandlers())
    const report = await runSelfTest(session, { ...BASE, windowStatus: 'hidden', timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.equal(report.protocol, 1)
    assert.equal(report.window, 'hidden')
    assert.equal(report.exitCode, 0)
    assert.equal(report.fatal, undefined)
    assert.ok(report.checks.every(check => check.ok))
    assert.ok(session.requests.includes('screen'))
    assert.match(formatSelfTestReport(report), /通过/)
  })

  test('fails when ready never arrives', async () => {
    const session = new FakeSession(bootHandlers())
    session.events = []
    const report = await runSelfTest(session, { ...BASE, timeoutMs: 5_000 })

    assert.equal(report.ok, false)
    const ready = report.checks.find(check => check.name === '准备完成')
    assert.equal(ready?.ok, false)
    assert.match(String(ready?.detail), /超时/)
  })

  test('fails on a fatal error in the engine log', async () => {
    const session = new FakeSession(bootHandlers(LOG_FATAL))
    const report = await runSelfTest(session, { ...BASE, timeoutMs: 5_000 })

    assert.equal(report.ok, false)
    const fatal = report.checks.find(check => check.name === '无致命错误')
    assert.equal(fatal?.ok, false)
    assert.match(String(report.fatal), /NullReferenceException/)
  })

  test('fails when the window is still visible', async () => {
    const session = new FakeSession(bootHandlers())
    const report = await runSelfTest(session, { ...BASE, windowStatus: 'visible', timeoutMs: 5_000 })

    assert.equal(report.ok, false)
    const window = report.checks.find(check => check.name === '窗口隐藏')
    assert.equal(window?.ok, false)
  })

  test('waits for the game to leave the Initializing state', async () => {
    let polls = 0
    const session = new FakeSession({
      ...bootHandlers(),
      state: () => {
        polls += 1
        return { state: polls < 3 ? 'Initializing' : 'WaitInput', isWaitInput: polls >= 3, inputType: 'EnterKey' }
      },
    })
    const report = await runSelfTest(session, { ...BASE, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    const ready = report.checks.find(check => check.name === '游戏就绪')
    assert.equal(ready?.ok, true)
    assert.match(String(ready?.detail), /WaitInput/)
  })
})

describe('runSelfTest smoke', () => {
  test('clicks the first button when buttons exist', async () => {
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [{ text: '开始' }] }),
      click: () => ({ ok: true }),
    })
    const report = await runSelfTest(session, { scenario: 'smoke', allowProgress: true, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.ok(session.requests.includes('click'))
    const interaction = report.checks.find(check => check.name === '交互')
    assert.equal(interaction?.ok, true)
    assert.match(String(interaction?.detail), /点击按钮 0/)
  })

  test('sends Enter when the title screen waits for an Enter key', async () => {
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      key: () => ({ ok: true }),
    })
    const report = await runSelfTest(session, { scenario: 'smoke', allowProgress: true, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.ok(session.requests.includes('key'))
    assert.ok(!session.requests.includes('input'))
  })

  test('refuses smoke without allowProgress and still closes the session', async () => {
    const session = new FakeSession(bootHandlers())
    const report = await runSelfTest(session, { scenario: 'smoke', timeoutMs: 5_000 })

    assert.equal(report.ok, false)
    const guard = report.checks.find(check => check.name === '进度保护')
    assert.equal(guard?.ok, false)
    assert.equal(session.exited, true)
    assert.equal(session.exitCode, 0)
  })
})

describe('runSelfTest fuzz', () => {
  test('uses a deterministic action sequence for the same seed', async () => {
    const make = () =>
      new FakeSession({
        ...bootHandlers(),
        buttons: () => ({ buttons: [] }),
        input: () => ({ ok: true }),
        key: () => ({ ok: true }),
      })
    const first = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      input: () => ({ ok: true }),
      key: () => ({ ok: true }),
    })
    const second = make()
    const a = await runSelfTest(first, { scenario: 'fuzz', allowProgress: true, steps: 5, seed: 42, timeoutMs: 5_000 })
    const b = await runSelfTest(second, { scenario: 'fuzz', allowProgress: true, steps: 5, seed: 42, timeoutMs: 5_000 })

    assert.equal(a.ok, true)
    assert.equal(b.ok, true)
    assert.deepEqual(a.actions, b.actions)
    const steps = a.checks.find(check => check.name === 'fuzz 步数')
    assert.equal(steps?.ok, true)
    assert.match(String(steps?.detail), /5\/5/)
  })

  test('fails with an early-exit check when the process dies mid-fuzz', async () => {
    let states = 0
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      state: () => {
        states += 1
        if (states > 3) {
          session.exited = true
          session.exitCode = 1
          throw new Error('引擎已退出')
        }
        return { state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }
      },
      key: () => ({ ok: true }),
    })
    const report = await runSelfTest(session, { scenario: 'fuzz', allowProgress: true, steps: 10, seed: 1, timeoutMs: 5_000 })

    assert.equal(report.ok, false)
    const early = report.checks.find(check => check.name === '无提前退出')
    assert.equal(early?.ok, false)
    assert.equal(report.exitCode, 1)
  })
})

describe('runSelfTest compile', () => {
  test('reads Analysis.log and reports a clean parse run', async () => {
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 0
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => LOG_OK,
      timeoutMs: 5_000,
    })

    assert.equal(report.ok, true)
    assert.equal(report.analysisPath, 'C:/game/Analysis.log')
    assert.ok(report.checks.some(check => check.name === 'Analysis.log' && check.ok))
    assert.equal(report.exitCode, 0)
  })

  test('prefers the uncapped debug/console.log when it has more diagnostics', async () => {
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 0
    const analysis = logWithWarnings([
      '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"',
    ])
    const consoleLog = logWithWarnings([
      '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"',
      '警告Lv2:ERB\\B.ERB:第13行:无法解析的标识符"BAR"',
    ])
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => analysis,
      consolePath: 'C:/game/debug/console.log',
      readConsoleLog: async () => consoleLog,
      timeoutMs: 5_000,
    })

    assert.equal(report.ok, true)
    assert.equal(report.diagnosticsSource, 'console')
    assert.equal(report.diagnosticsPath, 'C:/game/debug/console.log')
    assert.equal(report.diagnosticsTotal, 2)
    assert.ok(report.checks.some(check => check.name === '完整诊断' && check.ok))
  })

  test('uses the existing overwritten console dump even when it existed before spawn', async () => {
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 0
    const analysis = logWithWarnings([
      '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"',
    ])
    const consoleLog = logWithWarnings([
      '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"',
      '警告Lv2:ERB\\B.ERB:第13行:无法解析的标识符"BAR"',
    ])
    let receivedPath: string | undefined
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => analysis,
      consolePath: 'C:/game/debug/console.log',
      readConsoleLog: async path => {
        receivedPath = path
        return consoleLog
      },
      timeoutMs: 5_000,
    })

    assert.equal(receivedPath, 'C:/game/debug/console.log')
    assert.equal(report.diagnosticsSource, 'console')
    assert.equal(report.diagnosticsTotal, 2)
  })

  test('fails a compile run when the requested window is still visible', async () => {
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 0
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => LOG_OK,
      windowStatus: 'visible',
      timeoutMs: 5_000,
    })

    assert.equal(report.ok, false)
    const window = report.checks.find(check => check.name === '窗口隐藏')
    assert.equal(window?.ok, false)
  })

  test('closes a finished parser that waits at its console prompt', async () => {
    const session = new FakeSession()
    session.outputs = ['文件解析完成：结果输出至Analysis.log', '※※※已创建Log文件Analysis.log※※※', '按回车键或者点击鼠标左键结束程序']
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => LOG_OK,
      timeoutMs: 5_000,
    })

    assert.equal(report.ok, true)
    assert.equal(session.exited, true)
    assert.equal(report.exitCode, 0)
    const parse = report.checks.find(check => check.name === '解析完成')
    assert.equal(parse?.ok, true)
    assert.match(String(parse?.detail), /文件解析完成/)
  })

  test('fails a compile run with a non-zero exit code', async () => {
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 1
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => LOG_OK,
      timeoutMs: 5_000,
    })

    assert.equal(report.ok, false)
    const clean = report.checks.find(check => check.name === '干净退出')
    assert.equal(clean?.ok, false)
  })
})

describe('runSelfTest compile baseline', () => {
  function store() {
    let saved: BaselineFile | undefined
    let loads = 0
    const options = (overrides: Partial<SelfTestBaselineOptions> = {}): SelfTestBaselineOptions => ({
      mode: 'auto',
      path: 'C:/baselines/test.json',
      gameRoot: 'C:/game',
      engineFile: 'Emuera.exe',
      engineVersion: '1824+v24',
      load: async () => {
        loads += 1
        return saved === undefined ? {} : { data: saved }
      },
      save: async (_path, data) => {
        saved = data
      },
      ...overrides,
    })
    return { options, get saved() { return saved }, get loads() { return loads } }
  }

  async function run(log: string, baseline: SelfTestBaselineOptions) {
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 0
    return runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => log,
      baseline,
      timeoutMs: 5_000,
    })
  }

  test('records a first baseline and then compares against it', async () => {
    const memory = store()
    const firstLog = logWithWarnings(['警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"'])
    const first = await run(firstLog, memory.options())

    assert.equal(first.ok, true)
    assert.equal(first.baseline?.mode, 'record')
    assert.equal(first.baseline?.created, true)
    assert.equal(memory.saved?.entries.length, 1)

    const secondLog = logWithWarnings(['警告Lv2:ERB\\A.ERB:第99行:无法解析的标识符"FOO"'])
    const second = await run(secondLog, memory.options())

    assert.equal(second.ok, true)
    assert.equal(second.baseline?.mode, 'compare')
    assert.equal(second.baseline?.newCount, 0)
    const check = second.checks.find(item => item.name === '无新增严重诊断')
    assert.equal(check?.ok, true)
  })

  test('records a complete baseline from console.log without the 9999 truncation flag', async () => {
    const memory = store()
    const analysisLines = Array.from({ length: 9_999 }, () => '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"')
    const consoleLines = Array.from({ length: 10_000 }, () => '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"')
    const session = new FakeSession()
    session.exited = true
    session.exitCode = 0
    const report = await runSelfTest(session, {
      scenario: 'compile',
      analysisPath: 'C:/game/Analysis.log',
      readAnalysisLog: async () => logWithWarnings(analysisLines),
      consolePath: 'C:/game/debug/console.log',
      readConsoleLog: async () => logWithWarnings(consoleLines),
      baseline: memory.options(),
      timeoutMs: 5_000,
    })

    assert.equal(report.ok, true)
    assert.equal(report.diagnosticsSource, 'console')
    assert.equal(report.diagnosticsTotal, 10_000)
    assert.equal(report.baseline?.truncated, undefined)
    assert.equal(memory.saved?.truncated, undefined)
    assert.equal(memory.saved?.entries[0]?.count, 10_000)
  })

  test('detects a new diagnostic beyond the Analysis.log cap in a complete console baseline', async () => {
    const memory = store()
    const base = Array.from({ length: 10_000 }, () => '警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"')
    const extra = [...base, '警告Lv2:ERB\\A.ERB:第13行:无法解析的标识符"BAR"']
    const runWith = async (lines: string[]) => {
      const session = new FakeSession()
      session.exited = true
      session.exitCode = 0
      return runSelfTest(session, {
        scenario: 'compile',
        analysisPath: 'C:/game/Analysis.log',
        readAnalysisLog: async () => logWithWarnings(lines.slice(0, 9_999)),
        consolePath: 'C:/game/debug/console.log',
        readConsoleLog: async () => logWithWarnings(lines),
        baseline: memory.options(),
        timeoutMs: 5_000,
      })
    }

    const first = await runWith(base)
    assert.equal(first.ok, true)
    assert.equal(first.baseline?.truncated, undefined)

    const second = await runWith(extra)
    assert.equal(second.ok, false)
    assert.equal(second.baseline?.newCount, 1)
    assert.equal(second.baseline?.truncated, undefined)
    const check = second.checks.find(item => item.name === '无新增严重诊断')
    assert.equal(check?.ok, false)
  })

  test('fails a truncated baseline comparison instead of reporting a clean zero', async () => {
    const memory = store()
    const truncated: BaselineFile = {
      version: 1,
      createdAt: '',
      engineFile: 'Emuera.exe',
      gameRoot: 'C:/game',
      truncated: true,
      entries: [{
        kind: 'unresolved-identifier',
        severity: 2,
        file: 'ERB/A.ERB',
        line: 1,
        message: '无法解析的标识符"FOO"',
        count: 1,
      }],
    }
    const report = await run(
      logWithWarnings(['警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"']),
      memory.options({ load: async () => ({ data: truncated }) }),
    )

    assert.equal(report.ok, false)
    const check = report.checks.find(item => item.name === '无新增严重诊断')
    assert.equal(check?.ok, false)
    assert.match(String(check?.detail), /9999 上限/)
  })

  test('fails when the edit adds a new Lv1/Lv2 diagnostic', async () => {
    const memory = store()
    await run(logWithWarnings([]), memory.options())
    const report = await run(
      logWithWarnings(['警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"NEW"']),
      memory.options(),
    )

    assert.equal(report.ok, false)
    assert.equal(report.baseline?.newCount, 1)
    const check = report.checks.find(item => item.name === '无新增严重诊断')
    assert.equal(check?.ok, false)
    assert.match(String(check?.detail), /Lv1\/Lv2/)
  })

  test('records but does not fail when failOnNew is none', async () => {
    const memory = store()
    await run(logWithWarnings([]), memory.options())
    const report = await run(
      logWithWarnings(['警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"NEW"']),
      memory.options({ failOnNew: 'none' }),
    )

    assert.equal(report.ok, true)
    assert.equal(report.baseline?.newCount, 1)
    const check = report.checks.find(item => item.name === '无新增严重诊断')
    assert.equal(check?.ok, true)
    assert.match(String(check?.detail), /仅记录/)
  })

  test('rebuilds a corrupt baseline in auto mode', async () => {
    const memory = store()
    const report = await run(
      logWithWarnings(['警告Lv2:ERB\\A.ERB:第12行:无法解析的标识符"FOO"']),
      memory.options({ load: async () => ({ error: '坏文件' }) }),
    )

    assert.equal(report.ok, true)
    assert.equal(report.baseline?.recreated, true)
    assert.equal(memory.saved?.entries.length, 1)
  })

  test('fails a compare run when a corrupt baseline is explicitly requested', async () => {
    const memory = store()
    const report = await run(
      logWithWarnings([]),
      memory.options({ mode: 'compare', load: async () => ({ error: '坏文件' }) }),
    )

    assert.equal(report.ok, false)
    const check = report.checks.find(item => item.name === '基线')
    assert.equal(check?.ok, false)
  })
})

describe('mulberry32', () => {
  test('is deterministic and stays in [0, 1)', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    for (let i = 0; i < 10; i += 1) {
      const value = a()
      assert.equal(value, b())
      assert.ok(value >= 0 && value < 1)
    }
  })
})

describe('runSelfTest action verification', () => {
  test('retries an action only when both waiting state and screen stay unchanged, and leaves notes', async () => {
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      key: () => ({ ok: true }),
    })
    const report = await runSelfTest(session, { scenario: 'smoke', allowProgress: true, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.equal(report.retries, 2)
    assert.ok(report.actions.some(action => /重试 key Enter/.test(action)))
    assert.match(String(report.note), /动作生效校验/)
    assert.match(formatSelfTestReport(report), /动作生效校验：重试 2 次/)
    assert.equal(session.requests.filter(name => name === 'key').length, 3)
  })

  test('does not retry when the screen changes after the action', async () => {
    let screens = 0
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      key: () => ({ ok: true }),
      screen: () => {
        screens += 1
        return { lines: screens <= 2 ? ['标题'] : ['标题', '开始游戏'] }
      },
    })
    const report = await runSelfTest(session, { scenario: 'smoke', allowProgress: true, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.equal(report.retries, undefined)
    assert.equal(session.requests.filter(name => name === 'key').length, 1)
  })

  test('does not retry when the waiting state changes after the action', async () => {
    let states = 0
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      key: () => ({ ok: true }),
      state: () => {
        states += 1
        return states <= 2
          ? { state: 'WaitInput', isWaitInput: true, inputType: 'EnterKey' }
          : { state: 'WaitInput', isWaitInput: true, inputType: 'StringValue' }
      },
    })
    const report = await runSelfTest(session, { scenario: 'smoke', allowProgress: true, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.equal(report.retries, undefined)
    assert.equal(session.requests.filter(name => name === 'key').length, 1)
  })

  test('prefers the epoch-aware wait when the session supports it', async () => {
    const epochs: number[] = []
    const session = new FakeSession(bootHandlers())
    session.waitForEventAfter = async (predicate, afterSeq) => {
      epochs.push(afterSeq)
      return session.events.find(predicate)
    }
    const report = await runSelfTest(session, { ...BASE, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.deepEqual(epochs, [0])
  })

  test('reports a retry that took effect without claiming the action never changed the screen', async () => {
    let screens = 0
    const session = new FakeSession({
      ...bootHandlers(),
      buttons: () => ({ buttons: [] }),
      key: () => ({ ok: true }),
      screen: () => {
        screens += 1
        // boot screen, before-action screen, after-action screen (unchanged), retry screen (changed)
        return { lines: screens <= 3 ? ['标题'] : ['标题', '开始游戏'] }
      },
    })
    const report = await runSelfTest(session, { scenario: 'smoke', allowProgress: true, timeoutMs: 5_000 })

    assert.equal(report.ok, true)
    assert.equal(report.retries, 1)
    assert.match(String(report.note), /重试后观察到/)
    assert.equal(session.requests.filter(name => name === 'key').length, 2)
  })
})
