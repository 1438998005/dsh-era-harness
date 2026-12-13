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
 * @module dsh-era-harness/tools/game
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'

const encoder = new TextEncoder()
import type { Config } from '../config.ts'
import {
  CliDebugSession,
  ERA_ENGINE_ERROR_CODES,
  EraEngineError,
  listEngineCandidates,
  pickEngine,
  supportsCliDebug,
  type CliDebugEvent,
  type EngineCandidate,
  type EngineOutputSource,
} from '../domain/engine/clidebug.ts'
import { activeJobForExe, activeSession, listSessions, registerSession, removeSession, type EngineWindowState } from '../domain/engine/sessions.ts'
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
}

const MAX_EXTRA_ARGS = 10
const MAX_EXTRA_ARG_LENGTH = 120
const MAX_TEXT_LENGTH = 1000
const MAX_EXPR_LENGTH = 500
const MAX_RESULT_SUMMARY_BYTES = 65_536
const MAX_OPTIONAL_LINES = 1_500
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000
const DEFAULT_COMMAND_TIMEOUT_MS = 20_000
const DEFAULT_OUTPUT_BYTES = 262_144

const snapshotOutputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    jobId: { type: 'string' },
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

function boundedJson(value: unknown, maxBytes: number): string {
  const text = JSON.stringify(value) ?? ''
  if (encoder.encode(text).byteLength <= maxBytes) return text
  const decoded = new TextDecoder('utf8').decode(encoder.encode(text).subarray(0, maxBytes))
  return `${decoded} …[truncated]`
}

function clampTimeout(value: unknown, fallback: number): number {
  const timeout = asFiniteInt(value)
  if (timeout === undefined) return fallback
  return Math.min(60_000, Math.max(100, timeout))
}

function snapshot(session: ActiveSessionLike, maxOutputBytes: number): GameSessionSnapshot {
  return {
    jobId: session.jobId,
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
    recentOutput: session.session.recentOutput(maxOutputBytes),
  }
}

interface ActiveSessionLike {
  jobId: string
  session: CliDebugSession
  exePath: string
  exeName: string
  window?: EngineWindowState | undefined
  windowDetail?: string | undefined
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
    `会话：${report.jobId}`,
    `引擎：${report.exeName}${report.pid !== -1 ? `（PID ${report.pid}）` : ''}`,
    `状态：${report.exited ? `已退出（退出码 ${report.exitCode ?? '无'}${report.killed ? '，强制结束' : ''}）` : '运行中'}`,
    `窗口：${windowLabel(report.window)}${report.windowDetail === undefined ? '' : `（${report.windowDetail}）`}`,
  ]
  if (report.engineVersion !== '') lines.push(`协议/版本：protocol=${report.protocol === -1 ? '未知' : report.protocol} version=${report.engineVersion}`)
  if (report.events.length > 0) {
    lines.push('最近事件：')
    for (const event of report.events.slice(-5)) lines.push(`- ${event}`)
  }
  if (report.recentOutput !== '') lines.push('', '最近输出：', report.recentOutput)
  return lines.join('\n')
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

/**
 * Register start/control tools for realtime Emuera debugging.
 * @param ctx - plugin context with `tools` and dsh background-job services.
 * @param config - resolved plugin configuration.
 */
export function registerGameTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_game_start',
    description:
      'Start the real Emuera engine in CliDebug mode as a background dsh session. '
      + 'Approval is required before spawning the process. Engine output, dialog, wait and state events '
      + 'are streamed into the job output ring; use era_game_control or job_output to inspect them. '
      + 'The engine itself may write saves or lazy-loading caches, so this is not a read-only operation.',
    parameters: {
      exe: { type: 'string', description: 'Optional engine file name or relative path inside the game root' },
      args: { type: 'array', items: { type: 'string' }, description: 'Optional fixed engine CLI arguments after --CliDebug' },
      handshakeTimeoutMs: { type: 'number', description: 'Optional handshake timeout in milliseconds' },
      hideWindow: { type: 'boolean', description: 'Optional: hide the engine Win32 windows after launch (ShowWindow SW_HIDE)' },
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

      let closureSession: CliDebugSession | undefined
      let cancelled = false
      const lazySources: readonly EngineOutputSource[] = [
        { channel: 'stdout', read: from => closureSession?.outputSources[0]?.read(from) ?? { text: '', nextOffset: from, lossy: false } },
        { channel: 'stderr', read: from => closureSession?.outputSources[1]?.read(from) ?? { text: '', nextOffset: from, lossy: false } },
      ]

      const jobId = jobs.start({
        kind: 'era-engine',
        label: `Emuera CliDebug: ${engine.fileName}`,
        owner: exec.agent?.id,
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
        registerSession({
          jobId,
          session,
          exePath: engine.filePath,
          exeName: engine.fileName,
          startedAt: Date.now(),
          window: windowState.window,
          ...(windowState.detail === undefined ? {} : { windowDetail: windowState.detail }),
        })
        const snapshotValue = snapshot({ jobId, session, exePath: engine.filePath, exeName: engine.fileName, window: windowState.window }, config.maxLogBytes)
        const notes = ['后续用 era_game_control 发送 input/click/key/state/debug 等命令；也可用 job_output 读取原始输出流。']
        if (windowState.window === 'hidden') notes.push('窗口已隐藏（B 路线；窗口对象仍存在，不是真无头）。')
        if (windowState.window === 'failed') notes.push(`窗口隐藏失败：${windowState.detail ?? '未知原因'}`)
        if (windowState.window === 'unsupported') notes.push('当前平台不支持隐藏窗口。')
        return {
          jobId,
          snapshot: snapshotValue,
          active: listSessions().map(entry => snapshot(entry, config.maxLogBytes)),
          note: notes.join('\n'),
        }
      } catch (error) {
        removeSession(jobId)
        closureSession?.dispose()
        jobs.kill(jobId, exec.agent?.id, 'handshake failed')
        throw error instanceof Error ? error : new EraEngineError(String(error), ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_game_control',
    description:
      'Control an approved live Emuera CliDebug session. Read actions return current screen, state, buttons or log; '
      + 'input/click/key/debug send commands into the already-approved session; quit closes it cleanly. '
      + 'Use job_output for the raw streamed ring after this call.',
    parameters: {
      jobId: { type: 'string', description: 'Optional job/session id; required when more than one era session is active' },
      action: {
        type: 'string',
        enum: ['status', 'screen', 'state', 'buttons', 'log', 'input', 'click', 'key', 'debug', 'quit'],
      },
      text: { type: 'string', description: 'Dialog text for input action' },
      index: { type: 'number', description: 'Button index for click action' },
      key: { type: 'string', description: 'Key name/code for key action' },
      expr: { type: 'string', description: 'ERA expression for debug action' },
      lines: { type: 'number', description: 'Optional line count for screen/log actions (1-1500)' },
      hideInfo: { type: 'boolean', description: 'Optional flag for log action to hide info lines' },
      timeoutMs: { type: 'number', description: 'Optional command timeout in milliseconds' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string' },
          snapshot: snapshotOutputSchema,
          resultSummary: { type: 'string' },
          events: { type: 'array', items: { type: 'string' } },
          exited: { type: 'boolean' },
          exitCode: { type: 'number' },
        },
      },
      render: (_args, value) => {
        const report = value as { action: string; snapshot: GameSessionSnapshot; resultSummary?: string; exited: boolean }
        const lines = [`控制动作：${report.action}`, formatSnapshot(report.snapshot)]
        if (report.resultSummary !== undefined) lines.push('', `引擎结果：${report.resultSummary}`)
        if (report.exited) lines.push('会话已退出。')
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args) {
      const record = asRecord(args)
      const sessionEntry = activeSession(asString(record.jobId))
      if (!sessionEntry) throw new EraEngineError('没有可控制的 era 引擎会话；先调用 era_game_start', ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
      const action = asString(record.action) ?? 'status'
      const timeout = clampTimeout(record.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS)
      let result: CliDebugEvent | undefined

      if (action === 'status') {
        // Read snapshot only.
      } else if (action === 'quit') {
        await sessionEntry.session.quit()
        removeSession(sessionEntry.jobId)
      } else {
        result = await sessionEntry.session.request(buildControlCommand(action, record), timeout)
      }

      return {
        action,
        snapshot: snapshot(sessionEntry, config.maxLogBytes),
        ...result === undefined ? {} : { resultSummary: boundedJson(result, MAX_RESULT_SUMMARY_BYTES) },
        events: sessionEntry.session.snapshotEvents(20).map(event => String(event.type)),
        exited: sessionEntry.session.isExited(),
        exitCode: sessionEntry.session.getExitCode() ?? -1,
      }
    },
  }))
}
