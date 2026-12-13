/**
 * Bounded, transport-agnostic Emuera self-tests.
 *
 * The runner only needs a {@link SelfTestSession}; the dsh tool wires a real
 * `CliDebugSession`, while tests use a fake session. Scenarios are deliberately
 * small: compile (parse mode + Analysis.log), boot (ready/state/screen/log),
 * smoke (one interaction), and fuzz (seeded random interactions).
 *
 * This module does not spawn processes and does not hide windows. The caller
 * owns process lifecycle, approval, and window state.
 *
 * @module dsh-era-harness/domain/engine/selftest
 */

import { readFile } from 'node:fs/promises'
import type { CliDebugEvent } from './clidebug.ts'
import {
  buildBaseline,
  diffBaseline,
  formatBaselineSummary,
  DIAGNOSTIC_CAP,
  loadBaseline,
  newSevereCount,
  saveBaseline,
  type BaselineComparison,
  type BaselineFile,
  type BaselineMode,
  type FailOnNew,
} from './baseline.ts'
import { parseLog } from '../log/parser.ts'
import type { LogSession } from '../log/types.ts'

/** The four self-test scenarios. */
export type SelfTestScenario = 'compile' | 'boot' | 'smoke' | 'fuzz'

/** Window state reported by the caller after hiding. */
export type SelfTestWindowState = 'hidden' | 'visible' | 'unsupported' | 'failed'

/** The subset of `CliDebugSession` a scenario needs. */
export interface SelfTestSession {
  readonly pid?: number | undefined
  getHello(): { protocol?: number | undefined; version?: string | undefined } | undefined
  request(cmd: Record<string, unknown>, timeoutMs?: number): Promise<CliDebugEvent>
  waitForEvent(predicate: (event: CliDebugEvent) => boolean, timeoutMs: number): Promise<CliDebugEvent | undefined>
  recentOutput(maxBytes: number): string
  isExited(): boolean
  getExitCode(): number | null | undefined
  wasKilled(): boolean
  quit(graceMs?: number): Promise<void>
  dispose(): void
  waitForExit?(): Promise<void>
}

/** One named check. */
export interface SelfTestCheck {
  name: string
  ok: boolean
  detail: string
}

/** One compact diagnostic copied from the engine log parser. */
export interface SelfTestDiagnostic {
  kind: string
  severity: number
  file: string
  line: number
  message: string
}

/** Isolation metadata carried into the report by the tool. */
export interface SelfTestIsolation {
  isolated: boolean
  /** Copy root; only present when the copy was kept. */
  root?: string
  /** Engine path inside the copy; only present when the copy was kept. */
  engine?: string
  copyDurationMs?: number
  cleanup?: 'deleted' | 'kept' | 'failed'
  /** Relative paths omitted from the copy. */
  exclude?: string[]
  error?: string
}

/** Baseline request for a compile scenario. */
export interface SelfTestBaselineOptions {
  mode: BaselineMode
  path: string
  gameRoot: string
  engineFile: string
  engineVersion?: string
  /** Root to strip from absolute diagnostic paths; defaults to gameRoot. */
  sourceRoot?: string
  failOnNew?: FailOnNew
  /** Current diagnostics came from a complete source (debug/console.log). */
  full?: boolean
  load?: (path: string) => Promise<{ data?: BaselineFile; error?: string }>
  save?: (path: string, data: BaselineFile) => Promise<void>
}

/** One scenario report. */
export interface SelfTestReport {
  scenario: SelfTestScenario
  ok: boolean
  durationMs: number
  pid?: number | undefined
  protocol?: number | undefined
  version?: string | undefined
  window?: SelfTestWindowState | undefined
  checks: SelfTestCheck[]
  diagnostics: SelfTestDiagnostic[]
  diagnosticsTotal: number
  fatal?: string | undefined
  isolation?: SelfTestIsolation | undefined
  baseline?: BaselineComparison | undefined
  actions: string[]
  outputTail: string
  exitCode?: number | null | undefined
  killed: boolean
  analysisPath?: string | undefined
  diagnosticsPath?: string | undefined
  diagnosticsSource?: 'analysis' | 'console' | undefined
  note?: string | undefined
}

/** Options for one run. */
export interface SelfTestOptions {
  scenario: SelfTestScenario
  steps?: number
  seed?: number
  timeoutMs?: number
  commandTimeoutMs?: number
  allowProgress?: boolean
  windowStatus?: SelfTestWindowState
  analysisPath?: string
  readAnalysisLog?: (path: string) => Promise<string>
  /** Full, uncapped diagnostics dump written by the engine, when available. */
  consolePath?: string
  readConsoleLog?: (path: string) => Promise<string>
  isolation?: SelfTestIsolation
  baseline?: SelfTestBaselineOptions
}

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_TIMEOUT_MS = 600_000
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000
const MAX_STEPS = 200
const MAX_DIAGNOSTICS = 50
const MAX_ACTIONS = 20
const MAX_OUTPUT_BYTES = 4_096

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function clampTimeout(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(5_000, Math.floor(value)))
}

function clampSteps(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 20
  return Math.min(MAX_STEPS, Math.max(1, Math.floor(value)))
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function addCheck(checks: SelfTestCheck[], name: string, ok: boolean, detail: string): void {
  checks.push({ name, ok, detail })
}

function windowCheck(state: SelfTestWindowState): SelfTestCheck {
  return {
    name: '窗口隐藏',
    ok: state === 'hidden' || state === 'unsupported',
    detail: state === 'hidden' ? '已隐藏' : state === 'unsupported' ? '平台不支持（已跳过）' : state,
  }
}

function pushAction(actions: string[], action: string): void {
  actions.push(action)
  if (actions.length > MAX_ACTIONS) actions.shift()
}

async function safeRequest(
  session: SelfTestSession,
  cmd: Record<string, unknown>,
  timeoutMs: number,
  actions: string[],
  label: string,
): Promise<CliDebugEvent | undefined> {
  try {
    const result = await session.request(cmd, timeoutMs)
    pushAction(actions, label)
    return result
  } catch (error) {
    pushAction(actions, `${label}: ${errorText(error)}`)
    return undefined
  }
}

function compactDiagnostics(parsed: LogSession): {
  diagnostics: SelfTestDiagnostic[]
  diagnosticsTotal: number
  fatal?: string | undefined
} {
  const diagnostics = parsed.diagnostics.slice(-MAX_DIAGNOSTICS).map(item => ({
    kind: item.kind,
    severity: item.severity,
    file: item.file,
    line: item.line,
    message: item.message,
  }))
  if (parsed.fatalError === null) {
    return { diagnostics, diagnosticsTotal: parsed.diagnostics.length }
  }
  const exception = parsed.fatalError.exceptionClass || '未知异常'
  const message = parsed.fatalError.exceptionMessage || '无消息'
  return {
    diagnostics,
    diagnosticsTotal: parsed.diagnostics.length,
    fatal: `${exception}：${message}`,
  }
}

function emptyBaseline(mode: 'record' | 'compare', path: string, created: boolean): BaselineComparison {
  return {
    mode,
    path,
    created,
    newDiagnostics: [],
    removedDiagnostics: [],
    newCount: 0,
    removedCount: 0,
    unchangedCount: 0,
  }
}

async function applyBaseline(
  parsed: LogSession,
  options: SelfTestBaselineOptions,
): Promise<{ comparison: BaselineComparison; ok: boolean; detail: string }> {
  const load = options.load ?? loadBaseline
  const save = options.save ?? saveBaseline
  const path = options.path

  const record = async (recreated = false): Promise<{ comparison: BaselineComparison; ok: boolean; detail: string }> => {
    try {
      const data = buildBaseline(parsed, {
        gameRoot: options.gameRoot,
        engineFile: options.engineFile,
        ...(options.engineVersion === undefined ? {} : { engineVersion: options.engineVersion }),
        ...(options.sourceRoot === undefined ? {} : { sourceRoot: options.sourceRoot }),
        ...(options.full === true ? { full: true } : {}),
      })
      await save(path, data)
      const comparison = emptyBaseline('record', path, true)
      if (recreated) comparison.recreated = true
      if (data.truncated === true) comparison.truncated = true
      return {
        comparison,
        ok: true,
        detail: `${recreated ? '原基线不可用，已重建；' : ''}${formatBaselineSummary(comparison)}；${path}`,
      }
    } catch (error) {
      const comparison = emptyBaseline('record', path, false)
      comparison.error = errorText(error)
      return { comparison, ok: false, detail: `写入基线失败：${errorText(error)}` }
    }
  }

  if (options.mode === 'record') return record()

  const loaded: { data?: BaselineFile; error?: string } = await load(path).catch(error => ({ error: errorText(error) }))
  if (options.mode === 'auto' && (loaded.error !== undefined || loaded.data === undefined)) {
    return record(loaded.error !== undefined)
  }
  if (loaded.error !== undefined) {
    const comparison = emptyBaseline('compare', path, false)
    comparison.error = loaded.error
    return { comparison, ok: false, detail: loaded.error }
  }
  if (loaded.data === undefined) {
    const comparison = emptyBaseline('compare', path, false)
    comparison.error = '基线不存在'
    return { comparison, ok: false, detail: `基线不存在：${path}` }
  }

  // A truncated baseline only knows the first 9999 diagnostics. Once a full
  // source is available, auto mode cannot compare against it; re-record so the
  // baseline covers the whole project instead of failing every later run.
  if (options.mode === 'auto' && options.full === true && loaded.data.truncated === true) {
    return record(true)
  }

  const comparison = diffBaseline(
    parsed,
    loaded.data,
    options.gameRoot,
    options.sourceRoot ?? options.gameRoot,
    options.full === true,
  )
  comparison.path = path
  return { comparison, ok: true, detail: `${formatBaselineSummary(comparison)}；${path}` }
}

function parseEngineText(text: string): LogSession {
  return parseLog(text.includes('# 日志') ? text : `# 日志\n${text}`)
}

function stateField(result: CliDebugEvent | undefined, key: string): unknown {
  return result?.[key]
}

async function waitForExit(session: SelfTestSession, timeoutMs: number): Promise<boolean> {
  if (session.isExited()) return true
  if (session.waitForExit) {
    const exited = await Promise.race([
      session.waitForExit().then(() => true),
      sleep(timeoutMs).then(() => false),
    ])
    return exited
  }
  const deadline = Date.now() + timeoutMs
  while (!session.isExited() && Date.now() < deadline) await sleep(100)
  return session.isExited()
}

async function finishSession(
  session: SelfTestSession,
  checks: SelfTestCheck[],
  timeoutMs: number,
): Promise<{ exitCode: number | null | undefined; killed: boolean }> {
  const wasExited = session.isExited()
  if (!wasExited) {
    try {
      await session.quit(Math.min(8_000, timeoutMs))
    } catch (error) {
      addCheck(checks, '干净退出', false, `quit 失败：${errorText(error)}`)
    }
  }
  const exitCode = session.getExitCode()
  const killed = session.wasKilled()
  if (!wasExited || !killed) {
    addCheck(
      checks,
      '干净退出',
      !killed && exitCode === 0,
      killed ? 'quit 超时，进程被强制结束' : `退出码 ${exitCode ?? '未知'}`,
    )
  }
  return { exitCode, killed }
}

async function checkReady(
  session: SelfTestSession,
  timeoutMs: number,
  checks: SelfTestCheck[],
  actions: string[],
): Promise<boolean> {
  const hello = session.getHello()
  addCheck(checks, '握手', hello !== undefined, hello === undefined ? '没有收到 hello' : `protocol=${hello.protocol ?? '?'}，version=${hello.version ?? '?'}`)
  const ready = await session.waitForEvent(event => event.type === 'ready', Math.min(timeoutMs, 60_000))
  addCheck(checks, '准备完成', ready !== undefined, ready === undefined ? '等待 ready 超时' : '收到 ready')
  if (ready !== undefined) pushAction(actions, 'ready')
  return hello !== undefined && ready !== undefined
}

async function waitForInteractiveState(
  session: SelfTestSession,
  timeoutMs: number,
  actions: string[],
): Promise<CliDebugEvent | undefined> {
  const deadline = Date.now() + timeoutMs
  let last: CliDebugEvent | undefined
  while (Date.now() < deadline) {
    last = await safeRequest(session, { cmd: 'state' }, 5_000, [], 'state wait')
    if (last !== undefined && last.isWaitInput === true) break
    if (session.isExited()) break
    await sleep(100)
  }
  const value = stateField(last, 'state')
  pushAction(actions, `state ${typeof value === 'string' ? value : '?'}`)
  return last
}

async function bootChecks(
  session: SelfTestSession,
  options: Required<Pick<SelfTestOptions, 'timeoutMs' | 'commandTimeoutMs'>>,
  checks: SelfTestCheck[],
  actions: string[],
): Promise<{ parsed?: LogSession; ready: boolean }> {
  const ready = await checkReady(session, options.timeoutMs, checks, actions)
  if (!ready) {
    return { ready: false }
  }

  const state = await waitForInteractiveState(session, options.timeoutMs, actions)
  const stateValue = stateField(state, 'state')
  const interactive = state?.isWaitInput === true
  addCheck(
    checks,
    '游戏就绪',
    interactive,
    interactive ? `state=${String(stateValue)}` : `state=${typeof stateValue === 'string' ? stateValue : '?'}，未进入等待输入（ready 只代表协议就绪）`,
  )
  addCheck(checks, 'state', typeof stateValue === 'string', typeof stateValue === 'string' ? String(stateValue) : 'state 命令失败或没有状态字段')

  const screen = await safeRequest(session, { cmd: 'screen', lines: 80 }, options.commandTimeoutMs, actions, 'screen')
  const lines = stateField(screen, 'lines')
  addCheck(
    checks,
    'screen',
    Array.isArray(lines) && lines.length > 0,
    Array.isArray(lines) ? `${lines.length} 行` : 'screen 命令失败或没有行',
  )

  const log = await safeRequest(session, { cmd: 'log', lines: 2_000 }, options.commandTimeoutMs, actions, 'log')
  const logText = stateField(log, 'log')
  const source = typeof logText === 'string' && logText.length > 0 ? logText : session.recentOutput(262_144)
  const parsed = parseEngineText(source)
  const summary = compactDiagnostics(parsed)
  addCheck(checks, '无致命错误', summary.fatal === undefined, summary.fatal ?? '没有 fatal')
  addCheck(
    checks,
    '日志解析',
    parsed.engine !== null || parsed.session.lazyIndexCount !== undefined || parsed.outputLineCount > 0,
    `诊断 ${summary.diagnosticsTotal} 条，正文 ${parsed.outputLineCount} 行`,
  )

  return { parsed, ready: true }
}

function interactionForState(
  state: CliDebugEvent | undefined,
): { cmd: Record<string, unknown>; label: string } {
  const inputType = stateField(state, 'inputType')
  const waitInput = stateField(state, 'isWaitInput') === true
  if (!waitInput) return { cmd: { cmd: 'key', key: 'Enter' }, label: 'key Enter' }
  if (inputType === 'EnterKey') return { cmd: { cmd: 'key', key: 'Enter' }, label: 'key Enter' }
  if (inputType === 'StringValue' || inputType === 'Anything') {
    return { cmd: { cmd: 'input', text: 'a' }, label: 'input a' }
  }
  return { cmd: { cmd: 'input', text: '1' }, label: 'input 1' }
}

async function smokeChecks(
  session: SelfTestSession,
  options: Required<Pick<SelfTestOptions, 'timeoutMs' | 'commandTimeoutMs'>>,
  checks: SelfTestCheck[],
  actions: string[],
): Promise<void> {
  const buttonsResult = await safeRequest(session, { cmd: 'buttons' }, options.commandTimeoutMs, actions, 'buttons')
  const rawButtons = stateField(buttonsResult, 'buttons')
  const buttons = Array.isArray(rawButtons) ? rawButtons : []

  let interacted = false
  if (buttons.length > 0) {
    const click = await safeRequest(session, { cmd: 'click', index: 0 }, options.commandTimeoutMs, actions, 'click 0')
    interacted = click !== undefined
    if (!interacted) {
      const retryButtons = await safeRequest(session, { cmd: 'buttons' }, options.commandTimeoutMs, actions, 'buttons retry')
      const retryRaw = stateField(retryButtons, 'buttons')
      const retryList = Array.isArray(retryRaw) ? retryRaw : []
      if (retryList.length > 0) {
        const retry = await safeRequest(session, { cmd: 'click', index: 0 }, options.commandTimeoutMs, actions, 'click 0 retry')
        interacted = retry !== undefined
      }
    }
  } else {
    const state = await safeRequest(session, { cmd: 'state' }, options.commandTimeoutMs, actions, 'state before input')
    const action = interactionForState(state)
    const result = await safeRequest(session, action.cmd, options.commandTimeoutMs, actions, action.label)
    interacted = result !== undefined
  }

  addCheck(checks, '交互', interacted, interacted ? (buttons.length > 0 ? '点击按钮 0' : '发送输入/回车') : '点击与输入都失败')

  const afterState = await safeRequest(session, { cmd: 'state' }, options.commandTimeoutMs, actions, 'state after interaction')
  const afterValue = stateField(afterState, 'state')
  addCheck(checks, '交互后 state', typeof afterValue === 'string', typeof afterValue === 'string' ? String(afterValue) : '没有状态字段')

  const afterScreen = await safeRequest(session, { cmd: 'screen', lines: 80 }, options.commandTimeoutMs, actions, 'screen after interaction')
  const afterLines = stateField(afterScreen, 'lines')
  addCheck(checks, '交互后 screen', Array.isArray(afterLines), Array.isArray(afterLines) ? `${afterLines.length} 行` : 'screen 失败')

  const afterLog = await safeRequest(session, { cmd: 'log', lines: 2_000 }, options.commandTimeoutMs, actions, 'log after interaction')
  const afterText = stateField(afterLog, 'log')
  const parsed = parseEngineText(typeof afterText === 'string' && afterText.length > 0 ? afterText : session.recentOutput(262_144))
  const summary = compactDiagnostics(parsed)
  addCheck(checks, '交互后无致命错误', summary.fatal === undefined, summary.fatal ?? '没有 fatal')
}

/** Small deterministic PRNG so fuzz failures have a reproducible seed. */
export function mulberry32(seed: number): () => number {
  let value = seed >>> 0
  return () => {
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

async function fuzzChecks(
  session: SelfTestSession,
  steps: number,
  seed: number,
  options: Required<Pick<SelfTestOptions, 'timeoutMs' | 'commandTimeoutMs'>>,
  checks: SelfTestCheck[],
  actions: string[],
): Promise<void> {
  const random = mulberry32(seed)
  let completed = 0
  let earlyExit = false
  let buttons: unknown[] = []

  for (let step = 0; step < steps; step += 1) {
    if (session.isExited()) {
      earlyExit = true
      break
    }

    if (step % 3 === 0 || buttons.length === 0) {
      const buttonResult = await safeRequest(session, { cmd: 'buttons' }, options.commandTimeoutMs, actions, `buttons #${step}`)
      const raw = stateField(buttonResult, 'buttons')
      buttons = Array.isArray(raw) ? raw : []
    }

    let acted = false
    if (buttons.length > 0 && random() < 0.55) {
      const index = Math.floor(random() * buttons.length)
      const click = await safeRequest(session, { cmd: 'click', index }, options.commandTimeoutMs, actions, `click ${index}`)
      acted = click !== undefined
    } else {
      const state = await safeRequest(session, { cmd: 'state' }, options.commandTimeoutMs, actions, `state #${step}`)
      if (state !== undefined) {
        const action = interactionForState(state)
        const result = await safeRequest(session, action.cmd, options.commandTimeoutMs, actions, `${action.label} #${step}`)
        acted = result !== undefined
      } else if (options.commandTimeoutMs > 0) {
        const key = ['Enter', 'Space', 'Escape'][Math.floor(random() * 3)] ?? 'Enter'
        const result = await safeRequest(session, { cmd: 'key', key }, options.commandTimeoutMs, actions, `key ${key} #${step}`)
        acted = result !== undefined
      }
    }

    if (!acted) {
      const state = await safeRequest(session, { cmd: 'state' }, options.commandTimeoutMs, actions, `state retry #${step}`)
      if (state === undefined && session.isExited()) {
        earlyExit = true
        break
      }
    }

    const after = await safeRequest(session, { cmd: 'state' }, options.commandTimeoutMs, actions, `state end #${step}`)
    if (after === undefined && session.isExited()) {
      earlyExit = true
      break
    }
    completed += 1
  }

  addCheck(checks, 'fuzz 步数', completed === steps, `${completed}/${steps}（seed=${seed}）`)
  addCheck(checks, '无提前退出', !earlyExit, earlyExit ? '进程在 fuzz 中退出' : '进程保持运行')

  const log = await safeRequest(session, { cmd: 'log', lines: 2_000 }, options.commandTimeoutMs, actions, 'log after fuzz')
  const text = stateField(log, 'log')
  const parsed = parseEngineText(typeof text === 'string' && text.length > 0 ? text : session.recentOutput(262_144))
  const summary = compactDiagnostics(parsed)
  addCheck(checks, 'fuzz 无致命错误', summary.fatal === undefined, summary.fatal ?? '没有 fatal')
}

async function waitForParseDone(session: SelfTestSession, timeoutMs: number): Promise<{ done: boolean; exited: boolean }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (session.isExited()) return { done: true, exited: true }
    const text = session.recentOutput(262_144)
    if (/文件解析完成|已创建Log文件\s*Analysis\.log/i.test(text)) return { done: true, exited: false }
    await sleep(250)
  }
  return { done: false, exited: session.isExited() }
}

async function compileChecks(
  session: SelfTestSession,
  options: Required<Pick<SelfTestOptions, 'timeoutMs' | 'commandTimeoutMs'>> & {
    analysisPath: string
    readAnalysisLog: (path: string) => Promise<string>
    consolePath?: string | undefined
    readConsoleLog?: ((path: string) => Promise<string>) | undefined
    baseline?: SelfTestBaselineOptions | undefined
  },
  checks: SelfTestCheck[],
  actions: string[],
): Promise<{
  parsed?: LogSession | undefined
  exitCode?: number | null | undefined
  killed: boolean
  baseline?: BaselineComparison | undefined
  diagnosticsPath?: string | undefined
  diagnosticsSource?: 'analysis' | 'console' | undefined
}> {
  const parse = await waitForParseDone(session, options.timeoutMs)
  addCheck(
    checks,
    '解析完成',
    parse.done,
    parse.done ? (parse.exited ? '解析结束后进程自行退出' : '检测到「文件解析完成」') : '等待解析完成超时',
  )

  // The parser ends with a console prompt ("按回车键…"), not a game input
  // wait, so a protocol `quit` is the reliable way to close it.
  if (parse.done && !session.isExited()) {
    await session.quit(Math.min(8_000, options.timeoutMs))
  }
  const exited = await waitForExit(session, 15_000)
  addCheck(checks, '解析进程退出', exited, exited ? `退出码 ${session.getExitCode() ?? '未知'}` : '解析结束后进程仍未退出')

  let text: string | undefined
  try {
    text = await options.readAnalysisLog(options.analysisPath)
    addCheck(checks, 'Analysis.log', true, options.analysisPath)
  } catch (error) {
    addCheck(checks, 'Analysis.log', false, `读取失败：${errorText(error)}`)
  }

  let parsed: LogSession | undefined
  let diagnosticsPath: string | undefined = options.analysisPath
  let diagnosticsSource: 'analysis' | 'console' = 'analysis'
  let diagnosticsComplete = false
  let baseline: BaselineComparison | undefined
  if (text !== undefined) {
    parsed = parseLog(text)
    let summary = compactDiagnostics(parsed)

    // Analysis.log is capped at 9999 diagnostics. The engine also writes the
    // uncapped console dump under debug/console.log; prefer it when it has
    // more entries, so compare sees the tail instead of fail-closing.
    if (options.consolePath !== undefined && options.readConsoleLog !== undefined) {
      try {
        const consoleText = await options.readConsoleLog(options.consolePath)
        const consoleParsed = parseLog(consoleText.includes('# 日志') ? consoleText : `# 日志\n${consoleText}`)
        if (consoleParsed.diagnostics.length > parsed.diagnostics.length) {
          parsed = consoleParsed
          diagnosticsPath = options.consolePath
          diagnosticsSource = 'console'
          diagnosticsComplete = true
          summary = compactDiagnostics(parsed)
          addCheck(
            checks,
            '完整诊断',
            true,
            `debug/console.log：诊断 ${summary.diagnosticsTotal} 条（Analysis.log 仅 ${compactDiagnostics(parseLog(text)).diagnosticsTotal} 条，已截断）`,
          )
        }
      } catch {
        // debug/console.log is optional; Analysis.log remains the fallback.
      }
    }

    addCheck(checks, '无致命错误', summary.fatal === undefined, summary.fatal ?? '没有 fatal')
    addCheck(checks, '日志解析', parsed.engine !== null || parsed.diagnostics.length > 0 || parsed.outputLineCount > 0, `诊断 ${summary.diagnosticsTotal} 条，正文 ${parsed.outputLineCount} 行`)

    if (options.baseline !== undefined && options.baseline.mode !== 'off') {
      const result = await applyBaseline(parsed, {
        ...options.baseline,
        ...(diagnosticsComplete ? { full: true } : {}),
      })
      baseline = result.comparison
      addCheck(checks, '基线', result.ok, result.detail)
      if (result.ok && result.comparison.mode === 'compare') {
        const failOnNew = options.baseline.failOnNew ?? 'severe'
        const threshold = newSevereCount(result.comparison, failOnNew)
        const name = failOnNew === 'any' ? '无新增诊断' : '无新增严重诊断'
        if (result.comparison.truncated === true) {
          addCheck(
            checks,
            name,
            false,
            `诊断达到 ${DIAGNOSTIC_CAP} 上限，尾部未比较，新增/消失不可判定`,
          )
        } else {
          const detail = threshold === 0
            ? `新增 ${result.comparison.newCount} 条，${failOnNew === 'none' ? '仅记录' : '未触发失败阈值'}`
            : `新增 ${threshold} 条${failOnNew === 'severe' ? ' Lv1/Lv2' : ''}，判失败`
          addCheck(checks, name, threshold === 0, detail)
        }
      }
    }
  }

  if (!exited) {
    try {
      await session.quit(Math.min(8_000, options.timeoutMs))
    } catch (error) {
      addCheck(checks, '清理解析进程', false, errorText(error))
    }
  }
  const exitCode = session.getExitCode()
  const killed = session.wasKilled()
  addCheck(
    checks,
    '干净退出',
    !killed && exitCode === 0,
    killed ? '解析超时，进程被强制结束' : `退出码 ${exitCode ?? '未知'}`,
  )
  return {
    parsed,
    exitCode,
    killed,
    ...(baseline === undefined ? {} : { baseline }),
    ...(diagnosticsPath === undefined ? {} : { diagnosticsPath }),
    ...(diagnosticsSource === undefined ? {} : { diagnosticsSource }),
  }
}

/**
 * Run one scenario. The caller must have spawned the session and, when wanted,
 * hidden its windows. This function always tries to leave the session closed.
 */
export async function runSelfTest(session: SelfTestSession, options: SelfTestOptions): Promise<SelfTestReport> {
  const startedAt = Date.now()
  const scenario = options.scenario
  const timeoutMs = clampTimeout(options.timeoutMs)
  const commandTimeoutMs = Math.max(1_000, Math.min(timeoutMs, options.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS))
  const effective = { timeoutMs, commandTimeoutMs }
  const checks: SelfTestCheck[] = []
  const actions: string[] = []
  let parsed: LogSession | undefined
  let baseline: BaselineComparison | undefined
  let exitCode: number | null | undefined
  let killed = false
  let note: string | undefined
  let diagnosticsPath: string | undefined
  let diagnosticsSource: 'analysis' | 'console' | undefined

  try {
    if (scenario === 'compile') {
      if (options.analysisPath === undefined) {
        addCheck(checks, 'Analysis.log', false, '没有提供 analysisPath')
      } else {
        const result = await compileChecks(
          session,
          {
            ...effective,
            analysisPath: options.analysisPath,
            readAnalysisLog: options.readAnalysisLog ?? (path => readFile(path, 'utf8')),
            ...(options.consolePath === undefined ? {} : { consolePath: options.consolePath }),
            ...(options.readConsoleLog === undefined ? {} : { readConsoleLog: options.readConsoleLog }),
            ...(options.baseline === undefined ? {} : { baseline: options.baseline }),
          },
          checks,
          actions,
        )
        parsed = result.parsed
        exitCode = result.exitCode
        killed = result.killed
        baseline = result.baseline
        diagnosticsPath = result.diagnosticsPath
        diagnosticsSource = result.diagnosticsSource
      }
    } else {
      if ((scenario === 'smoke' || scenario === 'fuzz') && options.allowProgress !== true) {
        note = 'smoke/fuzz 会推进剧情并可能写入 sav；必须显式 allowProgress=true'
        addCheck(checks, '进度保护', false, note)
      } else {
        const boot = await bootChecks(session, effective, checks, actions)
        parsed = boot.parsed
        if (boot.ready && scenario === 'smoke') {
          await smokeChecks(session, effective, checks, actions)
        } else if (boot.ready && scenario === 'fuzz') {
          await fuzzChecks(session, clampSteps(options.steps), options.seed ?? 1, effective, checks, actions)
        }
      }
    }
  } catch (error) {
    addCheck(checks, '场景执行', false, errorText(error))
  } finally {
    if (scenario !== 'compile' || exitCode === undefined) {
      const closed = await finishSession(session, checks, timeoutMs)
      exitCode = closed.exitCode
      killed = closed.killed
    }
    session.dispose()
  }

  if (options.windowStatus !== undefined) checks.push(windowCheck(options.windowStatus))

  const hello = session.getHello()
  const summary = parsed === undefined ? { diagnostics: [], diagnosticsTotal: 0 } : compactDiagnostics(parsed)
  const ok = checks.length > 0 && checks.every(check => check.ok)
  const report: SelfTestReport = {
    scenario,
    ok,
    durationMs: Date.now() - startedAt,
    checks,
    diagnostics: summary.diagnostics,
    diagnosticsTotal: summary.diagnosticsTotal,
    actions: actions.slice(-MAX_ACTIONS),
    outputTail: session.recentOutput(MAX_OUTPUT_BYTES),
    killed,
  }
  if (session.pid !== undefined) report.pid = session.pid
  if (hello?.protocol !== undefined) report.protocol = hello.protocol
  if (hello?.version !== undefined) report.version = hello.version
  if (options.windowStatus !== undefined) report.window = options.windowStatus
  if (options.isolation !== undefined) report.isolation = options.isolation
  if (baseline !== undefined) report.baseline = baseline
  if ('fatal' in summary && summary.fatal !== undefined) report.fatal = summary.fatal
  if (exitCode !== undefined) report.exitCode = exitCode
  if (options.analysisPath !== undefined) report.analysisPath = options.analysisPath
  if (diagnosticsPath !== undefined) report.diagnosticsPath = diagnosticsPath
  if (diagnosticsSource !== undefined) report.diagnosticsSource = diagnosticsSource
  if (note !== undefined) report.note = note
  return report
}

const WINDOW_LABELS: Record<SelfTestWindowState, string> = {
  hidden: '已隐藏',
  visible: '可见',
  unsupported: '平台不支持',
  failed: '隐藏失败',
}

/** Render a compact Chinese report for the tool and the manual smoke script. */
export function formatSelfTestReport(report: SelfTestReport): string {
  const lines: string[] = []
  lines.push(`Emuera 自测：${report.scenario} ${report.ok ? '✅ 通过' : '❌ 失败'}`)
  const meta: string[] = [`耗时 ${(report.durationMs / 1000).toFixed(1)}s`]
  if (report.pid !== undefined) meta.push(`PID ${report.pid}`)
  if (report.protocol !== undefined) meta.push(`protocol=${report.protocol}`)
  if (report.version !== undefined) meta.push(report.version)
  lines.push(meta.join('；'))
  if (report.window !== undefined) lines.push(`窗口：${WINDOW_LABELS[report.window]}`)
  if (report.isolation !== undefined) {
    const isolation = report.isolation
    const cleanup = isolation.cleanup === 'kept'
      ? `已保留 ${isolation.root ?? ''}`.trim()
      : isolation.cleanup === 'failed'
        ? `清理失败${isolation.error === undefined ? '' : `：${isolation.error}`}`
        : isolation.cleanup === 'deleted'
          ? '已删除'
          : ''
    const excluded = isolation.exclude === undefined || isolation.exclude.length === 0
      ? ''
      : `；排除 ${isolation.exclude.length} 项`
    lines.push(`隔离副本：${isolation.isolated ? '是' : '否'}${excluded}${cleanup === '' ? '' : `；${cleanup}`}${isolation.error !== undefined && isolation.cleanup !== 'failed' ? `；${isolation.error}` : ''}`)
  }
  if (report.baseline !== undefined) {
    const baseline = report.baseline
    lines.push(`基线：${formatBaselineSummary(baseline)}${baseline.recreated === true ? '（已重建）' : ''}${baseline.error === undefined ? '' : `；错误：${baseline.error}`}`)
    for (const item of baseline.newDiagnostics.slice(0, 5)) {
      lines.push(`- 新增 Lv${item.severity} ${item.file}:${item.line} ${item.message}${item.count > 1 ? ` ×${item.count}` : ''}`)
    }
    for (const item of baseline.removedDiagnostics.slice(0, 3)) {
      lines.push(`- 消失 Lv${item.severity} ${item.file} ${item.message}${item.count > 1 ? ` ×${item.count}` : ''}`)
    }
  }
  lines.push('')
  lines.push('检查：')
  for (const check of report.checks) {
    lines.push(`- ${check.ok ? '✅' : '❌'} ${check.name}：${check.detail}`)
  }
  lines.push('')
  lines.push(`诊断：${report.diagnosticsTotal} 条${report.fatal === undefined ? '' : `；致命：${report.fatal}`}`)
  if (report.diagnosticsSource === 'console') lines.push('诊断源：debug/console.log（完整，不受 9999 上限）')
  for (const diagnostic of report.diagnostics.slice(-5)) {
    lines.push(`- Lv${diagnostic.severity} ${diagnostic.file}:${diagnostic.line} ${diagnostic.message}`)
  }
  if (report.actions.length > 0) lines.push(`\n最近动作：${report.actions.slice(-8).join(' → ')}`)
  if (report.exitCode !== undefined) lines.push(`退出码：${report.exitCode ?? '未知'}${report.killed ? '（强制结束）' : ''}`)
  if (report.note !== undefined) lines.push(`说明：${report.note}`)
  if (report.outputTail.trim()) lines.push(`\n输出尾部：\n${report.outputTail.trim().split(/\r?\n/).slice(-12).join('\n')}`)
  return lines.join('\n')
}
