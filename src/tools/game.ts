/**
 * Realtime engine debug tools: start an Emuera CliDebug session as a dsh
 * background job, then send commands and read live protocol events through one
 * control tool.
 *
 * The start call is the approval boundary. Once approved, later control calls
 * steer the already-authorized session; the generic `job_output` / `job_list`
 * tools shipped by dsh provide the same live output ring if the model wants
 * raw output.
 *
 * Model-facing contract highlights:
 * - interactive actions read live state afterwards (`stateAfter`, `moved`);
 * - a command timeout degrades to a live read (`settled=false`, `timedOut`);
 * - output is incremental since the previous control call plus a small tail;
 * - sessions belong to the calling agent, with a per-agent quota;
 * - unread `dialog`/`wait` events block a new interaction and are returned first.
 *
 * @module dsh-era-harness/tools/game
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import type { Config } from '../config.ts'
import {
  CliDebugSession,
  ERA_ENGINE_ERROR_CODES,
  EraEngineError,
  eventSeqOf,
  isCommandTimeout,
  listEngineCandidates,
  pickEngine,
  supportsCliDebug,
  type CliDebugEvent,
  type EngineCandidate,
  type EngineOutputSource,
} from '../domain/engine/clidebug.ts'
import {
  activeJobForExe,
  MAX_SESSIONS_PER_AGENT,
  registerSession,
  removeSession,
  resolveSession,
  sessionsForAgent,
  sessionsOwnedBy,
  stopAllSessions,
  stopSessionsForAgent,
  type ActiveEraSession,
  type EngineLiveState,
  type EngineWindowState,
} from '../domain/engine/sessions.ts'
import { hideMainWindow } from '../domain/engine/window.ts'
import { gameRootSourceLabel, resolveGameRoot } from '../domain/identity.ts'
import { isInsideRoot } from '../domain/path.ts'

/** Local structural types for the optional dsh job registry. */
export interface EraJobHandle {
  append(text: string): void
  updateProgress(line: string): void
}

export interface EraJobOutcome {
  status: 'completed' | 'failed' | 'killed'
  detail?: string
}

export interface EraJobSpec {
  kind: string
  label: string
  owner?: string | undefined
  toolCall?: { callId: string; rootCallId: string }
  outputLimitBytes?: number
  output?: readonly EngineOutputSource[]
  run(handle: EraJobHandle): { done: Promise<EraJobOutcome>; cancel(): void }
}

export interface EraJobRegistry {
  start(spec: EraJobSpec): string
  kill(id: string, caller?: string, reason?: string): void
}

/** One compact session snapshot returned to the model. */
export interface GameSessionSnapshot {
  jobId: string
  agentId?: string
  pid: number
  exePath: string
  exeName: string
  protocol: number
  engineVersion: string
  exited: boolean
  exitCode: number
  killed: boolean
  window: string
  windowDetail?: string
  events: string[]
  recentOutput: string
  /** ISO timestamp when this snapshot was taken. */
  observedAt: string
}

/** Live state read after an interactive action. */
export interface ControlStateAfter {
  waitingFor: string
  state: string
  isWaitInput: boolean
  inputType?: string
  alive: boolean
  moved: boolean
  readAt: string
}

/** An unread `dialog`/`wait` event that arrived after the previous control call. */
export interface ControlPendingEvent {
  type: string
  seq: number
  text?: string
  ageMs?: number
}

/** One action outcome (also used as an item of the `actions` batch). */
export interface ControlActionResult {
  action: string
  ok: boolean
  settled: boolean
  resultSummary?: string
  resultPath?: string
  stateAfter?: ControlStateAfter
  timedOut?: boolean
  pending?: ControlPendingEvent
  logTail?: string
  notes: string[]
}

/** Result of one control tool call. */
export interface ControlToolResult {
  action: string
  snapshot: GameSessionSnapshot
  resultSummary?: string
  resultPath?: string
  stateAfter?: ControlStateAfter
  timedOut?: boolean
  settled: boolean
  pending?: ControlPendingEvent
  logTail?: string
  notes?: string[]
  outputDelta?: string
  outputDeltaTruncated?: boolean
  outputDeltaPath?: string
  sessions: string[]
  results?: ControlActionResult[]
  events: string[]
  exited: boolean
  exitCode: number
  observedAt: string
}

const MAX_EXTRA_ARGS = 10
const MAX_EXTRA_ARG_LENGTH = 120
const MAX_TEXT_LENGTH = 1_000
const MAX_EXPR_LENGTH = 500
const MAX_RESULT_SUMMARY_BYTES = 65_536
const MAX_OPTIONAL_LINES = 1_500
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000
const DEFAULT_COMMAND_TIMEOUT_MS = 20_000
const DEFAULT_OUTPUT_BYTES = 262_144
const MAX_SNAPSHOT_OUTPUT_BYTES = 16_384
const MAX_OUTPUT_DELTA_BYTES = 16_384
const MAX_LOG_TAIL_BYTES = 4_096
const MAX_FAILURE_TAIL_BYTES = 2_048
const MAX_BATCH_ACTIONS = 10
const MAX_PENDING_TEXT_CHARS = 500
const STATE_READ_TIMEOUT_MS = 2_000

const encoder = new TextEncoder()
let spillCounter = 0

const KNOWN_CONTROL_ACTIONS = new Set([
  'status', 'screen', 'state', 'buttons', 'log', 'input', 'click', 'key', 'debug', 'quit',
])

const snapshotOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    jobId: { type: 'string' },
    agentId: { type: 'string' },
    pid: { type: 'number' },
    exePath: { type: 'string' },
    exeName: { type: 'string' },
    protocol: { type: 'number' },
    engineVersion: { type: 'string' },
    exited: { type: 'boolean' },
    exitCode: { type: 'number' },
    killed: { type: 'boolean' },
    window: { type: 'string' },
    windowDetail: { type: 'string' },
    events: { type: 'array', items: { type: 'string' } },
    recentOutput: { type: 'string' },
    observedAt: { type: 'string' },
  },
} as const

const stateAfterSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    waitingFor: { type: 'string' },
    state: { type: 'string' },
    isWaitInput: { type: 'boolean' },
    inputType: { type: 'string' },
    alive: { type: 'boolean' },
    moved: { type: 'boolean' },
    readAt: { type: 'string' },
  },
} as const

const pendingEventSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string' },
    seq: { type: 'number' },
    text: { type: 'string' },
    ageMs: { type: 'number' },
  },
} as const

const actionResultSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string' },
    ok: { type: 'boolean' },
    settled: { type: 'boolean' },
    resultSummary: { type: 'string' },
    resultPath: { type: 'string' },
    stateAfter: stateAfterSchema,
    timedOut: { type: 'boolean' },
    pending: pendingEventSchema,
    logTail: { type: 'string' },
    notes: { type: 'array', items: { type: 'string' } },
  },
} as const

export function jobsFromContext(ctx: Context): EraJobRegistry | undefined {
  return (ctx as unknown as { jobs?: EraJobRegistry }).jobs
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asFiniteInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

function boundedString(value: unknown, maxLength: number, field: string): string | undefined {
  const text = asString(value)
  if (text === undefined) return undefined
  if (text.length > maxLength) throw new EraEngineError(`${field} 超过 ${maxLength} 字符上限`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  return text
}

function optionalLineCount(value: unknown): number | undefined {
  const lines = asFiniteInt(value)
  if (lines === undefined) return undefined
  if (lines < 1 || lines > MAX_OPTIONAL_LINES) {
    throw new EraEngineError(`lines 必须在 1 到 ${MAX_OPTIONAL_LINES} 之间`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  return lines
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function clampTimeout(value: unknown, fallback: number): number {
  const timeout = asFiniteInt(value)
  if (timeout === undefined) return fallback
  return Math.min(60_000, Math.max(100, timeout))
}

function snapshot(session: ActiveSessionLike, maxOutputBytes = MAX_SNAPSHOT_OUTPUT_BYTES): GameSessionSnapshot {
  const tailBytes = Math.max(256, Math.min(maxOutputBytes, MAX_SNAPSHOT_OUTPUT_BYTES))
  return {
    jobId: session.jobId,
    ...(session.agentId === undefined ? {} : { agentId: session.agentId }),
    pid: session.session.pid ?? -1,
    exePath: session.exePath,
    exeName: session.exeName,
    protocol: session.session.getHello()?.protocol ?? -1,
    engineVersion: session.session.getHello()?.version ?? '',
    exited: session.session.isExited(),
    exitCode: session.session.getExitCode() ?? -1,
    killed: session.session.wasKilled(),
    window: session.window ?? 'visible',
    ...(session.windowDetail === undefined ? {} : { windowDetail: session.windowDetail }),
    events: session.session.snapshotEvents(20).map(event => String(event.type)),
    recentOutput: session.session.recentOutput(tailBytes),
    observedAt: new Date().toISOString(),
  }
}

interface ActiveSessionLike {
  jobId: string
  agentId?: string | undefined
  session: CliDebugSession
  exePath: string
  exeName: string
  window?: EngineWindowState | undefined
  windowDetail?: string | undefined
  lastControlSeq?: number | undefined
  outputOffset?: number | undefined
  lastState?: EngineLiveState | undefined
}

function windowLabel(value: string): string {
  switch (value) {
    case 'hidden':
      return '已隐藏'
    case 'unsupported':
      return '平台不支持隐藏'
    case 'failed':
      return '隐藏失败'
    default:
      return '可见'
  }
}

function formatSnapshot(report: GameSessionSnapshot): string {
  const lines = [
    `会话：${report.jobId}${report.agentId === undefined ? '' : `（agent ${report.agentId}）`}`,
    `引擎：${report.exeName}${report.pid !== -1 ? `（PID ${report.pid}）` : ''}`,
    `状态：${report.exited ? `已退出（退出码 ${report.exitCode ?? '无'}${report.killed ? '，强制结束' : ''}）` : '运行中'}`,
    `窗口：${windowLabel(report.window)}${report.windowDetail === undefined ? '' : `（${report.windowDetail}）`}`,
  ]
  if (report.engineVersion !== '') lines.push(`协议/版本：protocol=${report.protocol === -1 ? '未知' : report.protocol} version=${report.engineVersion}`)
  if (report.events.length > 0) {
    lines.push('最近事件：')
    for (const event of report.events.slice(-5)) lines.push(`- ${event}`)
  }
  lines.push(`快照时间：${report.observedAt}`)
  if (report.recentOutput !== '') lines.push('', '最近输出：', report.recentOutput)
  return lines.join('\n')
}

function formatStateAfter(state: ControlStateAfter): string {
  const input = state.inputType === undefined ? '' : ` inputType=${state.inputType}`
  return `${state.waitingFor}（state=${state.state}${input}，alive=${state.alive}，moved=${state.moved}，读取于 ${state.readAt}）`
}

/** Session working directory from the tool execution context, when present. */
export function sessionWorkspace(exec: Readonly<ToolExecution>): string | undefined {
  return exec.agent?.session?.header?.cwd
}

/**
 * Resolve the engine to launch.
 *
 * A configured `gameRoot` wins. When it is empty the session workspace is the
 * fallback, so opening the game folder as the dsh workspace needs no profile
 * edit. Every failure names both ways out: set the workspace to the game
 * directory, or configure `gameRoot` in the preset.
 *
 * @param config - resolved plugin configuration.
 * @param exe - optional engine file name or relative path.
 * @param workspace - session working directory used when `gameRoot` is empty.
 * @returns the discovered engine.
 */
export async function resolveEngine(
  config: Config,
  exe?: string,
  workspace?: string,
): Promise<EngineCandidate> {
  const resolved = resolveGameRoot(config.gameRoot, workspace)
  if (!resolved) {
    throw new EraEngineError(
      'gameRoot 未配置，且当前会话没有工作目录：无法定位 eraTW 工程根。'
      + '两条出路：① 把 dsh 工作区设为游戏目录；② 在 preset 配置 gameRoot',
      ERA_ENGINE_ERROR_CODES.ENGINE_NOT_FOUND,
    )
  }
  const root = resolved.root
  const candidates = await listEngineCandidates(root)
  const wanted = exe?.trim()
  if (wanted !== undefined) {
    const direct = resolve(root, wanted)
    const statResult = await stat(direct).catch(() => undefined)
    if (statResult?.isFile()) {
      if (!isInsideRoot(root, direct)) {
        throw new EraEngineError('引擎路径不在配置的工程根内', ERA_ENGINE_ERROR_CODES.ENGINE_UNSUPPORTED)
      }
      const fileName = direct.split(/[\\/]/).pop() ?? direct
      if (!supportsCliDebug(fileName)) {
        throw new EraEngineError(`引擎 ${fileName} 的版本过低；CliDebug 需要 Emuera 15+`, ERA_ENGINE_ERROR_CODES.ENGINE_UNSUPPORTED)
      }
      return {
        filePath: direct,
        fileName,
        sizeBytes: statResult.size,
        mtimeMs: statResult.mtimeMs,
      }
    }
  }
  const candidate = pickEngine(candidates, wanted)
  if (!candidate) {
    const listed = candidates.map(item => item.fileName).join('、')
    throw new EraEngineError(
      `未找到 Emuera 可执行文件（工程根：${root}，来源：${gameRootSourceLabel(resolved.source)}）。`
      + `候选：${listed === '' ? '无' : listed}。`
      + '两条出路：① 把 dsh 工作区设为游戏目录；② 在 preset 配置 gameRoot',
      ERA_ENGINE_ERROR_CODES.ENGINE_NOT_FOUND,
    )
  }
  if (!isInsideRoot(root, candidate.filePath)) {
    throw new EraEngineError('引擎路径不在配置的工程根内', ERA_ENGINE_ERROR_CODES.ENGINE_UNSUPPORTED)
  }
  if (!supportsCliDebug(candidate.fileName)) {
    throw new EraEngineError(`引擎 ${candidate.fileName} 的版本过低；CliDebug 需要 Emuera 15+`, ERA_ENGINE_ERROR_CODES.ENGINE_UNSUPPORTED)
  }
  return candidate
}

export function buildControlCommand(action: string, args: Record<string, unknown>): Record<string, unknown> {
  switch (action) {
    case 'screen': {
      const lines = optionalLineCount(args.lines)
      return { cmd: 'screen', ...(lines === undefined ? {} : { lines }) }
    }
    case 'state':
      return { cmd: 'state' }
    case 'buttons':
      return { cmd: 'buttons' }
    case 'log': {
      const lines = optionalLineCount(args.lines)
      const hideInfo = optionalBoolean(args.hideInfo)
      return {
        cmd: 'log',
        ...(lines === undefined ? {} : { lines }),
        ...(hideInfo === undefined ? {} : { hideInfo }),
      }
    }
    case 'input': {
      const text = boundedString(args.text, MAX_TEXT_LENGTH, 'text')
      if (text === undefined) throw new EraEngineError('input 命令缺少 text', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
      return { cmd: 'input', text }
    }
    case 'click': {
      const index = asFiniteInt(args.index)
      if (index === undefined || index < 0) {
        throw new EraEngineError('click 需要非负 index', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
      }
      return { cmd: 'click', index }
    }
    case 'key': {
      const keyCode = boundedString(args.key, MAX_TEXT_LENGTH, 'key')
      if (keyCode === undefined) throw new EraEngineError('key 命令缺少 key', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
      return { cmd: 'key', key: keyCode }
    }
    case 'debug': {
      const expr = boundedString(args.expr, MAX_EXPR_LENGTH, 'expr')
      if (expr === undefined) throw new EraEngineError('debug 命令缺少 expr', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
      return { cmd: 'debug', expr }
    }
    default:
      throw new EraEngineError(`不支持的控制动作：${action}`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
}

/** Whether an action sends input into the engine (and needs post-action state read-back). */
export function isInteractiveAction(action: string): boolean {
  return action === 'input' || action === 'click' || action === 'key' || action === 'debug'
}

/** Compare two live states on the fields the model cares about. */
export function sameLiveState(a: EngineLiveState, b: EngineLiveState): boolean {
  return a.state === b.state
    && a.isWaitInput === b.isWaitInput
    && (a.inputType ?? '') === (b.inputType ?? '')
}

/** Human-readable waiting label, e.g. `WaitInput:EnterKey`. */
export function formatWaitingFor(state: Pick<EngineLiveState, 'state' | 'isWaitInput' | 'inputType'>): string {
  const base = state.state === '' ? '?' : state.state
  if (state.inputType !== undefined && state.inputType !== '') return `${base}:${state.inputType}`
  return state.isWaitInput ? `${base}(等待输入)` : base
}

function liveStateFromResult(result: CliDebugEvent, readAt: string): EngineLiveState | undefined {
  const state = typeof result.state === 'string' ? result.state : undefined
  if (state === undefined) return undefined
  return {
    state,
    isWaitInput: result.isWaitInput === true,
    ...(typeof result.inputType === 'string' ? { inputType: result.inputType } : {}),
    readAt,
  }
}

async function readLiveState(session: CliDebugSession, timeoutMs = STATE_READ_TIMEOUT_MS): Promise<EngineLiveState | undefined> {
  if (session.isExited()) return undefined
  try {
    const result = await session.request({ cmd: 'state' }, timeoutMs)
    return liveStateFromResult(result, new Date().toISOString())
  } catch {
    return undefined
  }
}

function pendingText(event: CliDebugEvent): string | undefined {
  for (const key of ['text', 'prompt', 'message', 'state']) {
    const value = event[key]
    if (typeof value === 'string' && value.trim() !== '') {
      return value.length > MAX_PENDING_TEXT_CHARS ? `${value.slice(0, MAX_PENDING_TEXT_CHARS)}…` : value
    }
  }
  return undefined
}

/** Find the first unread `dialog`/`wait` event newer than `afterSeq`. */
export function findPendingEvent(session: CliDebugSession, afterSeq: number): ControlPendingEvent | undefined {
  // Scan every retained event after the epoch: a fixed window could drop the
  // unread wait when many `out` events arrived since the previous call.
  const events = session.eventsAfter(afterSeq, 0)
  const found = events.find(event => event.type === 'dialog' || event.type === 'wait')
  if (!found) return undefined
  const text = pendingText(found)
  const at = typeof found.at === 'number' ? found.at : undefined
  return {
    type: found.type,
    seq: eventSeqOf(found),
    ...(text === undefined ? {} : { text }),
    ...(at === undefined ? {} : { ageMs: Math.max(0, Date.now() - at) }),
  }
}

function safeFilePart(value: string): string {
  const cleaned = value.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80)
  return cleaned === '' || /^\.+$/.test(cleaned) ? 'session' : cleaned
}

/** Unique spill file name; the counter avoids same-millisecond overwrites. */
function spillName(prefix: string, extension: string): string {
  spillCounter = (spillCounter + 1) % 1_000_000
  return `${prefix}-${Date.now()}-${spillCounter}.${extension}`
}

/** Decode the last `maxBytes` bytes without starting inside a UTF-8 sequence. */
function decodeTail(bytes: Uint8Array, maxBytes: number): string {
  let start = Math.max(0, bytes.byteLength - maxBytes)
  while (start < bytes.byteLength && (bytes[start]! & 0xc0) === 0x80) start += 1
  return new TextDecoder('utf8').decode(bytes.subarray(start))
}

/** Write a truncated payload to a per-session temp directory so the model can read the full text. */
async function spillText(jobId: string, name: string, text: string): Promise<string | undefined> {
  try {
    const dir = join(tmpdir(), 'dsh-era-harness', safeFilePart(jobId))
    await mkdir(dir, { recursive: true })
    const path = join(dir, name)
    await writeFile(path, text, 'utf8')
    return path
  } catch {
    return undefined
  }
}

async function summarizeJson(
  jobId: string,
  value: unknown,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean; path?: string }> {
  const full = JSON.stringify(value) ?? ''
  const bytes = encoder.encode(full)
  if (bytes.byteLength <= maxBytes) return { text: full, truncated: false }
  const decoded = new TextDecoder('utf8').decode(bytes.subarray(0, maxBytes))
  const path = await spillText(jobId, spillName('result', 'json'), full)
  return {
    text: `${decoded} …[truncated]`,
    truncated: true,
    ...(path === undefined ? {} : { path }),
  }
}

/** Incremental stdout since the previous control call, bounded with the full text spilled to disk. */
export interface OutputDelta {
  text: string
  nextOffset: number
  lossy: boolean
  truncated: boolean
  fullText?: string
}

export function readOutputDelta(entry: ActiveSessionLike, maxBytes = MAX_OUTPUT_DELTA_BYTES): OutputDelta | undefined {
  const from = entry.outputOffset ?? 0
  const source = entry.session.outputSources[0]
  if (!source) return undefined
  const read = source.read(from)
  entry.outputOffset = read.nextOffset
  if (read.text === '') {
    return read.lossy ? { text: '', nextOffset: read.nextOffset, lossy: true, truncated: false } : undefined
  }
  const bytes = encoder.encode(read.text)
  if (bytes.byteLength <= maxBytes) {
    return { text: read.text, nextOffset: read.nextOffset, lossy: read.lossy, truncated: false }
  }
  const tail = decodeTail(bytes, maxBytes)
  return {
    text: `…[truncated]\n${tail}`,
    nextOffset: read.nextOffset,
    lossy: read.lossy,
    truncated: true,
    fullText: read.text,
  }
}

/** Attach the live failure scene (state, output tail, stderr tail) while preserving the error code. */
export function withFailureContext(
  target: { session: CliDebugSession; exeName: string; exePath: string; jobId?: string },
  error: unknown,
  details: readonly string[],
): EraEngineError {
  const base = error instanceof EraEngineError
    ? error
    : new EraEngineError(
        error instanceof Error ? error.message : String(error),
        ERA_ENGINE_ERROR_CODES.COMMAND_FAILED,
        { cause: error },
      )
  const session = target.session
  const lines: string[] = ['', '[失败现场]', ...details]
  lines.push(session.isExited()
    ? `会话已退出：退出码 ${session.getExitCode() ?? '无'}${session.wasKilled() ? '（强制结束）' : ''}`
    : `会话仍存活：PID ${session.pid ?? '未知'}`)
  const out = session.recentOutput(MAX_FAILURE_TAIL_BYTES).trim()
  if (out !== '') lines.push('引擎输出尾部：', out)
  const err = session.recentStderr(1_024).trim()
  if (err !== '') lines.push('stderr 尾部：', err)
  return new EraEngineError(`${base.message}\n${lines.join('\n')}`, base.code, { cause: base })
}

/** One validated item of the `actions` batch. */
export interface BatchActionInput {
  action: string
  args: Record<string, unknown>
}

/** Validate the optional `actions` batch parameter. */
export function normalizeBatchActions(value: unknown): BatchActionInput[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    throw new EraEngineError('actions 必须是动作对象数组', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  if (value.length === 0) {
    throw new EraEngineError('actions 不能为空数组', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  if (value.length > MAX_BATCH_ACTIONS) {
    throw new EraEngineError(`actions 最多 ${MAX_BATCH_ACTIONS} 项`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  return value.map((item, index) => {
    const record = asRecord(item)
    const action = asString(record.action)
    if (action === undefined || action === '') {
      throw new EraEngineError(`actions[${index}] 缺少 action`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
    }
    if (!KNOWN_CONTROL_ACTIONS.has(action)) {
      throw new EraEngineError(`actions[${index}] 不支持的控制动作：${action}`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
    }
    return { action, args: record }
  })
}

export interface ControlActionOptions {
  timeoutMs: number
  checkPending?: boolean | undefined
  /** Timeout for the live `state` read-backs (default 2 s; tests may shorten it). */
  stateReadTimeoutMs?: number | undefined
}

/**
 * Execute one control action against a live session.
 *
 * Exported for tests; the tool layer wraps this with session resolution,
 * batching, incremental output and snapshot assembly.
 */
export async function executeControlAction(
  entry: ActiveSessionLike,
  action: string,
  args: Record<string, unknown>,
  options: ControlActionOptions = { timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS },
): Promise<ControlActionResult> {
  if (!KNOWN_CONTROL_ACTIONS.has(action)) {
    throw new EraEngineError(`不支持的控制动作：${action}`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  const session = entry.session
  const notes: string[] = []
  const timeout = clampTimeout(args.timeoutMs, options.timeoutMs)
  const stateTimeout = options.stateReadTimeoutMs ?? STATE_READ_TIMEOUT_MS

  if (action === 'quit') {
    try {
      await session.quit()
    } catch (error) {
      throw withFailureContext(entry, error, [`命令：quit`, `引擎：${entry.exeName}（${entry.exePath}）`])
    }
    const logTail = session.recentOutput(MAX_LOG_TAIL_BYTES)
    notes.push(`工作目录：${dirname(entry.exePath)}`)
    notes.push(session.isExited()
      ? `会话已退出（退出码 ${session.getExitCode() ?? '无'}${session.wasKilled() ? '，强制结束' : ''}）`
      : 'quit 宽限期结束前进程仍未退出，已尝试强制结束')
    return { action, ok: true, settled: true, logTail, notes }
  }

  if (session.isExited()) {
    entry.lastControlSeq = session.eventSeq()
    notes.push('会话已退出，未发送动作；已从注册表移除')
    return { action, ok: false, settled: true, notes }
  }

  if (action === 'status') {
    const live = await readLiveState(session, stateTimeout)
    if (live !== undefined) entry.lastState = live
    entry.lastControlSeq = session.eventSeq()
    notes.push('status 只读：不向引擎发送命令，返回当前快照')
    notes.push(live === undefined
      ? '实时 state 读取失败（超时或会话已退出）：仅返回快照，稍后可重试 state/screen'
      : `实时等待态：${formatWaitingFor(live)}`)
    return { action, ok: true, settled: true, notes }
  }

  if (!isInteractiveAction(action)) {
    let result: CliDebugEvent
    try {
      result = await session.request(buildControlCommand(action, args), timeout)
    } catch (error) {
      throw withFailureContext(entry, error, [
        `命令：${action}`,
        `引擎：${entry.exeName}（${entry.exePath}）`,
        `会话：${entry.jobId}`,
      ])
    }
    if (action === 'state') {
      const live = liveStateFromResult(result, new Date().toISOString())
      if (live !== undefined) entry.lastState = live
    }
    entry.lastControlSeq = session.eventSeq()
    const summary = await summarizeJson(entry.jobId, result, MAX_RESULT_SUMMARY_BYTES)
    if (summary.truncated) {
      notes.push(summary.path === undefined
        ? `引擎结果超过 ${MAX_RESULT_SUMMARY_BYTES} 字节已截断，且落盘失败`
        : `引擎结果超过 ${MAX_RESULT_SUMMARY_BYTES} 字节已截断，全文：${summary.path}`)
    }
    return {
      action,
      ok: true,
      settled: true,
      resultSummary: summary.text,
      ...(summary.path === undefined ? {} : { resultPath: summary.path }),
      notes,
    }
  }

  const cmd = buildControlCommand(action, args)

  if (options.checkPending === true) {
    const pending = findPendingEvent(session, entry.lastControlSeq ?? 0)
    if (pending !== undefined) {
      entry.lastControlSeq = session.eventSeq()
      notes.push(`检测到上次调用之后到达的未读 ${pending.type} 事件（seq=${pending.seq}）：本次未发送 ${action}，先返回该事件；读完后可再次调用动作`)
      return { action, ok: true, settled: false, pending, notes }
    }
  }

  const liveBefore = await readLiveState(session, stateTimeout)
  const before = liveBefore ?? entry.lastState
  if (liveBefore === undefined && entry.lastState !== undefined) {
    notes.push('动作前实时 state 读取失败：moved 以最近缓存的等待态为基线，可能失真')
  }
  const beforeSeq = session.eventSeq()
  let result: CliDebugEvent | undefined
  let timedOut = false
  try {
    result = await session.request(cmd, timeout)
  } catch (error) {
    if (isCommandTimeout(error)) {
      timedOut = true
      notes.push(`命令 ${action} 超时（${timeout}ms）：不抛错，返回实时状态与快照；引擎可能仍在处理，先看 stateAfter 再决定等待或重试`)
    } else {
      throw withFailureContext(entry, error, [
        `命令：${action}`,
        `引擎：${entry.exeName}（${entry.exePath}）`,
        `会话：${entry.jobId}`,
      ])
    }
  }

  const after = await readLiveState(session, stateTimeout)
  if (after !== undefined) entry.lastState = after
  const newEvents = session.eventsAfter(beforeSeq, 20)
  const newEventTypes = newEvents.map(event => String(event.type))
  const alive = !session.isExited()
  const stateMoved = before !== undefined && after !== undefined ? !sameLiveState(before, after) : undefined
  const eventMoved = newEvents.some(event => event.type === 'wait' || event.type === 'dialog')
  const moved = !alive || (stateMoved ?? eventMoved)
  const readAt = after?.readAt ?? new Date().toISOString()
  const stateAfter: ControlStateAfter = after === undefined
    ? { waitingFor: '?', state: '?', isWaitInput: false, alive, moved, readAt }
    : {
        waitingFor: formatWaitingFor(after),
        state: after.state,
        isWaitInput: after.isWaitInput,
        ...(after.inputType === undefined ? {} : { inputType: after.inputType }),
        alive,
        moved,
        readAt,
      }

  if (timedOut && after === undefined) {
    notes.push('实时 state 回读也超时；引擎可能仍忙，稍后用 state/screen 再查')
  }
  if (!timedOut && liveBefore !== undefined && after !== undefined && stateMoved === false && !eventMoved) {
    notes.push('stateAfter.moved=false：动作后等待态与动作前相同，动作可能未生效；先用 screen/state 确认，不要盲目重发')
  }
  if (newEventTypes.length > 0) notes.push(`动作后新事件：${newEventTypes.join('、')}`)

  const summary = result === undefined
    ? undefined
    : await summarizeJson(entry.jobId, result, MAX_RESULT_SUMMARY_BYTES)
  if (summary?.truncated === true) {
    notes.push(summary.path === undefined
      ? `引擎结果超过 ${MAX_RESULT_SUMMARY_BYTES} 字节已截断，且落盘失败`
      : `引擎结果超过 ${MAX_RESULT_SUMMARY_BYTES} 字节已截断，全文：${summary.path}`)
  }
  entry.lastControlSeq = session.eventSeq()
  return {
    action,
    ok: true,
    settled: !timedOut,
    ...(summary === undefined ? {} : { resultSummary: summary.text }),
    ...(summary?.path === undefined ? {} : { resultPath: summary.path }),
    stateAfter,
    ...(timedOut ? { timedOut: true } : {}),
    notes,
  }
}

function formatSessionIds(ids: readonly string[]): string {
  return ids.length === 0 ? '无' : ids.join('、')
}

/**
 * Try to hide the engine windows, but never fail the start call.
 *
 * `visible` means the caller did not ask for hiding; `hidden` means every
 * discovered top-level window is now invisible; `failed` keeps the reason.
 */
async function applyWindowHide(
  session: CliDebugSession,
  enabled: boolean,
): Promise<{ window: EngineWindowState; detail?: string | undefined }> {
  if (!enabled) return { window: 'visible' }
  const pid = session.pid
  if (pid === undefined) return { window: 'failed', detail: 'PID 尚未分配' }
  try {
    const result = await hideMainWindow(pid, { timeoutMs: 15_000 })
    if (result.hidden) {
      return { window: 'hidden', detail: `已隐藏 ${result.windows} 个窗口` }
    }
    if (result.reason === 'non-windows') {
      return { window: 'unsupported', detail: '当前平台不是 Windows' }
    }
    const reason = result.reason ?? 'unknown'
    return {
      window: 'failed',
      detail: result.detail === undefined ? reason : `${reason}: ${result.detail}`,
    }
  } catch (error) {
    return { window: 'failed', detail: error instanceof Error ? error.message : String(error) }
  }
}

function registerSessionLifecycle(ctx: Context): void {
  const loose = ctx as unknown as {
    on?: (event: string, listener: (payload: unknown) => void) => unknown
    effect?: (execute: () => () => void, label?: string) => unknown
  }
  if (typeof loose.on === 'function') {
    loose.on.call(ctx, 'agent/disposed', (payload: unknown) => {
      const agent = asRecord(asRecord(payload).agent)
      const id = asString(agent.id)
      if (id !== undefined) stopSessionsForAgent(id)
    })
  }
  if (typeof loose.effect === 'function') {
    loose.effect.call(ctx, () => () => {
      stopAllSessions()
    }, 'era-harness engine sessions')
  }
}

/**
 * Register start/control tools for realtime Emuera debugging.
 * @param ctx - plugin context with `tools` and dsh background-job services.
 * @param config - resolved plugin configuration.
 */
export function registerGameTools(ctx: Context, config: Config): void {
  registerSessionLifecycle(ctx)

  ctx.tools.register(defineTool({
    name: 'era_game_start',
    description:
      'Start the real Emuera engine in CliDebug mode as a background dsh session. '
      + 'Approval is required before spawning the process. Engine output, dialog, wait and state events '
      + 'are streamed into the job output ring; use era_game_control or job_output to inspect them. '
      + 'The engine itself may write saves or lazy-loading caches, so this is not a read-only operation. '
      + 'Runbook: one engine exe can run at a time; one agent may own at most 3 live sessions; '
      + 'sessions are owned by the calling agent and are stopped automatically when that agent is disposed or the plugin unloads. '
      + 'hideWindow is a B-route workaround (ShowWindow SW_HIDE): the window object still exists and the engine still needs an interactive desktop, it is not true headless. '
      + 'The snapshot is a small tail (<=16 KB) with observedAt; later control calls return only incremental output.',
    parameters: {
      exe: { type: 'string', description: 'Optional engine file name or relative path inside the game root' },
      args: { type: 'array', items: { type: 'string' }, description: 'Optional fixed engine CLI arguments after --CliDebug (max 10 args, 120 chars each)' },
      handshakeTimeoutMs: { type: 'number', description: 'Optional handshake timeout in milliseconds (100-60000, default 30000)' },
      hideWindow: { type: 'boolean', description: 'Optional: hide the engine Win32 windows after launch (ShowWindow SW_HIDE); B-route, not true headless' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          jobId: { type: 'string' },
          snapshot: snapshotOutputSchema,
          active: { type: 'array', items: snapshotOutputSchema },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const report = value as { snapshot: GameSessionSnapshot; note?: string }
        return [{ type: 'text', text: formatSnapshot(report.snapshot) + (report.note !== undefined ? `\n${report.note}` : '') }]
      },
    },
    async execute(args, exec) {
      const jobs = jobsFromContext(ctx)
      if (!jobs) throw new EraEngineError('后台任务服务不可用：当前 composition 未挂载 dsh jobs', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)

      const engine = await resolveEngine(config, asString(args.exe), sessionWorkspace(exec))
      const extraArgs = asStringArray(args.args).slice(0, MAX_EXTRA_ARGS)
      for (const extra of extraArgs) {
        if (extra.length > MAX_EXTRA_ARG_LENGTH) {
          throw new EraEngineError(`引擎参数超过 ${MAX_EXTRA_ARG_LENGTH} 字符上限`, ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
        }
      }
      const existingJob = activeJobForExe(engine.filePath)
      if (existingJob !== undefined) {
        throw new EraEngineError(`该引擎已经在会话中运行：${existingJob}`, ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
      }
      const agentId = exec.agent?.id
      if (agentId !== undefined) {
        const owned = sessionsOwnedBy(agentId)
        if (owned.length >= MAX_SESSIONS_PER_AGENT) {
          throw new EraEngineError(
            `当前 agent 已运行 ${owned.length} 个引擎会话（上限 ${MAX_SESSIONS_PER_AGENT}）：${formatSessionIds(owned.map(item => item.jobId))}；先 quit 释放后再启动`,
            ERA_ENGINE_ERROR_CODES.SESSION_ENDED,
          )
        }
      }

      let closureSession: CliDebugSession | undefined
      let cancelled = false
      const lazySources: readonly EngineOutputSource[] = [
        { channel: 'stdout', read: from => closureSession?.outputSources[0]?.read(from) ?? { text: '', nextOffset: from, lossy: false } },
        { channel: 'stderr', read: from => closureSession?.outputSources[1]?.read(from) ?? { text: '', nextOffset: from, lossy: false } },
      ]

      const jobId = jobs.start({
        kind: 'era-engine',
        label: `Emuera CliDebug: ${engine.fileName}`,
        owner: agentId,
        toolCall: { callId: exec.callId, rootCallId: exec.rootCallId },
        outputLimitBytes: config.maxLogBytes ?? DEFAULT_OUTPUT_BYTES,
        output: lazySources,
        run: handle => {
          closureSession = CliDebugSession.spawn(engine.filePath, extraArgs)
          const session = closureSession
          handle.append(`CliDebug 进程已拉起：${engine.fileName}（PID ${session.pid ?? '等待 OS 分配'}）`)
          const done: Promise<EraJobOutcome> = session.waitForExit().then(() => ({
            status: cancelled ? 'killed' : session.getExitCode() === 0 ? 'completed' : 'failed',
            detail: `退出码 ${session.getExitCode() ?? '无'}`,
          }))
          return {
            done,
            cancel: () => {
              cancelled = true
              void session.quit(1_000)
            },
          }
        },
      })

      try {
        const session = closureSession
        if (!session) throw new EraEngineError('后台任务启动后未创建会话', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
        const handshakeTimeout = clampTimeout(args.handshakeTimeoutMs, DEFAULT_HANDSHAKE_TIMEOUT_MS)
        await session.waitHello(handshakeTimeout)
        const windowState = await applyWindowHide(session, optionalBoolean(args.hideWindow) === true)
        const entry: ActiveEraSession = {
          jobId,
          ...(agentId === undefined ? {} : { agentId }),
          session,
          exePath: engine.filePath,
          exeName: engine.fileName,
          startedAt: Date.now(),
          window: windowState.window,
          ...(windowState.detail === undefined ? {} : { windowDetail: windowState.detail }),
          outputOffset: session.outputSources[0]?.read(0).nextOffset ?? 0,
        }
        registerSession(entry)
        const snapshotValue = snapshot(entry, config.maxLogBytes)
        const notes = [
          '后续用 era_game_control 发送 input/click/key/state/debug 等命令；也可用 job_output 读取原始输出流。',
          '控制结果只回增量输出 + 小尾部；完整输出可继续用 job_output 或动作 log。',
          `会话归属当前 agent${agentId === undefined ? '' : `（${agentId}）`}，每 agent 最多 ${MAX_SESSIONS_PER_AGENT} 个；agent 销毁或插件卸载时会自动关闭。`,
        ]
        if (windowState.window === 'hidden') notes.push('窗口已隐藏（B 路线；窗口对象仍存在，不是真无头）。')
        if (windowState.window === 'failed') notes.push(`窗口隐藏失败：${windowState.detail ?? '未知原因'}`)
        if (windowState.window === 'unsupported') notes.push('当前平台不支持隐藏窗口。')
        return {
          jobId,
          snapshot: snapshotValue,
          active: sessionsForAgent(agentId).map(item => snapshot(item, config.maxLogBytes)),
          note: notes.join('\n'),
        }
      } catch (error) {
        const wrapped = closureSession === undefined
          ? undefined
          : withFailureContext(
              { session: closureSession, exeName: engine.fileName, exePath: engine.filePath, jobId },
              error,
              [
                `引擎：${engine.fileName}（${engine.filePath}）`,
                `命令行：${[engine.filePath, '--CliDebug', ...extraArgs].join(' ')}`,
              ],
            )
        removeSession(jobId)
        closureSession?.dispose()
        jobs.kill(jobId, agentId, 'handshake failed')
        throw wrapped ?? (error instanceof Error ? error : new EraEngineError(String(error), ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED))
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_game_control',
    description:
      'Control an approved live Emuera CliDebug session. Read actions: status, screen, state, buttons, log. '
      + 'Interaction: input/click/key/debug; quit closes cleanly and returns the log tail. '
      + 'Runbook: click uses the 0-based index from buttons; input text <=1000 chars; screen/log lines 1-1500; '
      + 'debug takes an ERA expression <=500 chars. Interactive actions read live state afterwards and return '
      + 'stateAfter {waitingFor, state, isWaitInput, inputType, alive, moved, readAt}; moved=false means the waiting '
      + 'state did not change, so confirm with screen/state before resending. A command timeout does NOT throw: '
      + 'the call returns settled=false, timedOut=true plus a live state read. Output is incremental since the last '
      + 'control call (outputDelta, <=16 KB) plus a small tail in snapshot.recentOutput; truncated results are spilled '
      + 'to a temp file named in resultPath/outputDeltaPath. If a dialog/wait event arrived after the previous call, '
      + 'an interaction is NOT sent: pending is returned first (read it, then call again). actions=[{action,...}] runs '
      + 'up to 10 actions in order. jobId is optional when this agent owns exactly one session; errors list available ids. '
      + 'Use job_output for the raw streamed ring.',
    parameters: {
      jobId: { type: 'string', description: 'Optional job/session id; required when this agent owns more than one era session' },
      action: {
        type: 'string',
        enum: ['status', 'screen', 'state', 'buttons', 'log', 'input', 'click', 'key', 'debug', 'quit'],
      },
      actions: {
        type: 'array',
        description: 'Optional batch: up to 10 action objects run in order (e.g. [{action:"input",text:"1"},{action:"key",key:"Enter"},{action:"screen"}])',
        items: {
          type: 'object',
          additionalProperties: true,
          properties: {
            action: { type: 'string', enum: ['status', 'screen', 'state', 'buttons', 'log', 'input', 'click', 'key', 'debug', 'quit'] },
            text: { type: 'string' },
            index: { type: 'number' },
            key: { type: 'string' },
            expr: { type: 'string' },
            lines: { type: 'number' },
            hideInfo: { type: 'boolean' },
            timeoutMs: { type: 'number' },
          },
        },
      },
      text: { type: 'string', description: 'Dialog text for input action (max 1000 chars)' },
      index: { type: 'number', description: 'Button index for click action (0-based, as returned by buttons)' },
      key: { type: 'string', description: 'Key name/code for key action (e.g. Enter)' },
      expr: { type: 'string', description: 'ERA expression for debug action (max 500 chars)' },
      lines: { type: 'number', description: 'Optional line count for screen/log actions (1-1500)' },
      hideInfo: { type: 'boolean', description: 'Optional flag for log action to hide info lines' },
      timeoutMs: { type: 'number', description: 'Optional command timeout in milliseconds (100-60000, default 20000)' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string' },
          snapshot: snapshotOutputSchema,
          resultSummary: { type: 'string' },
          resultPath: { type: 'string' },
          stateAfter: stateAfterSchema,
          timedOut: { type: 'boolean' },
          settled: { type: 'boolean' },
          pending: pendingEventSchema,
          logTail: { type: 'string' },
          notes: { type: 'array', items: { type: 'string' } },
          outputDelta: { type: 'string' },
          outputDeltaTruncated: { type: 'boolean' },
          outputDeltaPath: { type: 'string' },
          sessions: { type: 'array', items: { type: 'string' } },
          results: { type: 'array', items: actionResultSchema },
          events: { type: 'array', items: { type: 'string' } },
          exited: { type: 'boolean' },
          exitCode: { type: 'number' },
          observedAt: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const report = value as ControlToolResult
        const lines = [`控制动作：${report.action}`, formatSnapshot(report.snapshot)]
        if (report.results !== undefined) {
          lines.push('', `批量动作（${report.results.length} 项）：`)
          for (const item of report.results) {
            const flags = `${item.ok ? '' : '（未执行/失败）'}${item.timedOut === true ? '（超时降级）' : ''}${item.settled ? '' : '（未稳定）'}`
            lines.push(`- ${item.action}${flags}`)
            if (item.resultSummary !== undefined) lines.push(`  结果：${item.resultSummary}`)
            if (item.stateAfter !== undefined) lines.push(`  实时状态：${formatStateAfter(item.stateAfter)}`)
            if (item.pending !== undefined) lines.push(`  未读事件：${item.pending.type}（seq=${item.pending.seq}）${item.pending.text === undefined ? '' : `：${item.pending.text}`}`)
            if (item.logTail !== undefined) lines.push('  退出日志尾部：', item.logTail)
            for (const note of item.notes) lines.push(`  说明：${note}`)
          }
        } else if (report.resultSummary !== undefined) {
          lines.push('', `引擎结果：${report.resultSummary}`)
        }
        if (report.stateAfter !== undefined) {
          lines.push('', `实时状态（stateAfter）：${formatStateAfter(report.stateAfter)}`)
          lines.push(`<state-after moved="${report.stateAfter.moved}" alive="${report.stateAfter.alive}">${report.stateAfter.waitingFor}</state-after>`)
        }
        if (report.pending !== undefined) {
          const age = report.pending.ageMs === undefined ? '' : `，${report.pending.ageMs}ms 前`
          const text = report.pending.text === undefined ? '' : `：${report.pending.text}`
          lines.push('', `未读事件：${report.pending.type}（seq=${report.pending.seq}${age}）${text}`)
        }
        if (report.outputDelta !== undefined) lines.push('', '本次新增输出：', report.outputDelta)
        if (report.outputDeltaTruncated === true) {
          lines.push(report.outputDeltaPath === undefined ? '（新增输出已截断，落盘失败）' : `（新增输出已截断，全文：${report.outputDeltaPath}）`)
        }
        if (report.logTail !== undefined) lines.push('', '退出日志尾部：', report.logTail)
        if (report.notes !== undefined) for (const note of report.notes) lines.push(`说明：${note}`)
        if (report.exited) lines.push('会话已退出。')
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      const record = asRecord(args)
      const agentId = exec.agent?.id
      const resolution = resolveSession(agentId, asString(record.jobId))
      if (!resolution.ok) {
        if (resolution.reason === 'none') {
          throw new EraEngineError('没有可控制的 era 引擎会话；先调用 era_game_start', ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
        }
        if (resolution.reason === 'missing') {
          const requested = asString(record.jobId)
          throw new EraEngineError(
            `找不到指定的 era 引擎会话${requested === undefined ? '' : `：${requested}`}；可用会话：${formatSessionIds(resolution.available)}`,
            ERA_ENGINE_ERROR_CODES.SESSION_ENDED,
          )
        }
        if (resolution.reason === 'forbidden') {
          throw new EraEngineError(
            `该会话属于其他 agent，不能控制；本 agent 可用会话：${formatSessionIds(resolution.available)}`,
            ERA_ENGINE_ERROR_CODES.SESSION_ENDED,
          )
        }
        throw new EraEngineError(
          `当前有多个 era 引擎会话，请用 jobId 指定；可用会话：${formatSessionIds(resolution.available)}`,
          ERA_ENGINE_ERROR_CODES.SESSION_ENDED,
        )
      }
      const entry = resolution.entry
      const batch = normalizeBatchActions(record.actions)
      const timeout = clampTimeout(record.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS)
      const actionName = asString(record.action) ?? (batch === undefined ? 'status' : 'batch')

      let results: ControlActionResult[] | undefined
      let last: ControlActionResult | undefined
      let pending: ControlPendingEvent | undefined
      let stateAfter: ControlStateAfter | undefined
      let timedOut = false
      let settled = true
      let logTail: string | undefined
      let resultSummary: string | undefined
      let resultPath: string | undefined
      const notes: string[] = []

      if (batch !== undefined) {
        const firstInteractive = batch.findIndex(item => isInteractiveAction(item.action))
        const prePending = firstInteractive >= 0 ? findPendingEvent(entry.session, entry.lastControlSeq ?? 0) : undefined
        if (prePending !== undefined) {
          entry.lastControlSeq = entry.session.eventSeq()
          pending = prePending
          settled = false
          notes.push(`检测到上次调用之后到达的未读 ${prePending.type} 事件（seq=${prePending.seq}）：整批 actions 未发送，先返回该事件；读完后可再次调用`)
        } else {
          const collected: ControlActionResult[] = []
          for (const item of batch) {
            if (entry.session.isExited() && item.action !== 'status') {
              collected.push({ action: item.action, ok: false, settled: true, notes: ['会话已退出，跳过该动作'] })
              break
            }
            const itemResult = await executeControlAction(
              entry,
              item.action,
              { ...item.args, ...(item.args.timeoutMs === undefined ? {} : { timeoutMs: item.args.timeoutMs }) },
              { timeoutMs: timeout, checkPending: false },
            )
            collected.push(itemResult)
            if (itemResult.timedOut === true) {
              timedOut = true
              settled = false
            }
            if (itemResult.pending !== undefined) pending = itemResult.pending
            if (itemResult.stateAfter !== undefined) stateAfter = itemResult.stateAfter
            if (itemResult.logTail !== undefined) logTail = itemResult.logTail
            if (!itemResult.ok) settled = false
            // Item notes stay on `results[i].notes`; copying them here would render each twice.
            if (itemResult.action === 'quit') break
          }
          results = collected
          last = collected[collected.length - 1]
        }
      } else {
        const single = await executeControlAction(entry, actionName, record, { timeoutMs: timeout, checkPending: true })
        last = single
        if (single.timedOut === true) timedOut = true
        settled = single.settled
        pending = single.pending
        stateAfter = single.stateAfter
        logTail = single.logTail
        resultSummary = single.resultSummary
        resultPath = single.resultPath
        notes.push(...single.notes)
      }

      if (entry.session.isExited()) {
        const quitAction = last?.action === 'quit' || (batch === undefined && actionName === 'quit')
        if (!quitAction) notes.push('会话已退出，已从注册表移除')
        removeSession(entry.jobId)
      }

      const delta = readOutputDelta(entry, MAX_OUTPUT_DELTA_BYTES)
      let outputDelta: string | undefined
      let outputDeltaTruncated: boolean | undefined
      let outputDeltaPath: string | undefined
      if (delta !== undefined) {
        if (delta.lossy) notes.push('部分输出因环形缓冲上限被跳过（lossy）')
        if (delta.text !== '') {
          outputDelta = delta.text
          if (delta.truncated) {
            outputDeltaTruncated = true
            if (delta.fullText !== undefined) {
              outputDeltaPath = await spillText(entry.jobId, spillName('output', 'log'), delta.fullText)
              if (outputDeltaPath === undefined) notes.push('新增输出超过上限且落盘失败')
            }
          }
        }
      }

      entry.lastControlSeq = entry.session.eventSeq()
      const snapshotValue = snapshot(entry, config.maxLogBytes)
      const result: ControlToolResult = {
        action: batch !== undefined ? 'batch' : actionName,
        snapshot: snapshotValue,
        settled,
        ...(resultSummary === undefined ? {} : { resultSummary }),
        ...(resultPath === undefined ? {} : { resultPath }),
        ...(stateAfter === undefined ? {} : { stateAfter }),
        ...(timedOut ? { timedOut: true } : {}),
        ...(pending === undefined ? {} : { pending }),
        ...(logTail === undefined ? {} : { logTail }),
        ...(notes.length === 0 ? {} : { notes }),
        ...(outputDelta === undefined ? {} : { outputDelta }),
        ...(outputDeltaTruncated === true ? { outputDeltaTruncated: true } : {}),
        ...(outputDeltaPath === undefined ? {} : { outputDeltaPath }),
        ...(results === undefined ? {} : { results }),
        sessions: sessionsForAgent(agentId).map(item => item.jobId),
        events: entry.session.snapshotEvents(20).map(event => String(event.type)),
        exited: entry.session.isExited(),
        exitCode: entry.session.getExitCode() ?? -1,
        observedAt: new Date().toISOString(),
      }
      return result
    },
  }))
}
