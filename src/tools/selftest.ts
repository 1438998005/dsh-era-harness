/**
 * `era_selftest`: run one bounded Emuera self-test as a background job.
 *
 * The tool owns process lifecycle (spawn, optional window hiding, quit) and
 * delegates the scenario to `domain/engine/selftest.ts`. Approval is handled by
 * `evaluateGameGate` before this execute runs; `smoke` / `fuzz` additionally
 * require `allowProgress: true` because they can advance the game and write saves.
 *
 * @module dsh-era-harness/tools/selftest
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { dirname, join, resolve } from 'node:path'
import type { Config } from '../config.ts'
import {
  CliDebugSession,
  ERA_ENGINE_ERROR_CODES,
  EraEngineError,
  type EngineOutputSource,
} from '../domain/engine/clidebug.ts'
import { activeJobForExe } from '../domain/engine/sessions.ts'
import { inspectConsoleLog } from '../domain/engine/consoleLog.ts'
import { hideMainWindow, type HideWindowResult } from '../domain/engine/window.ts'
import {
  createIsolatedGame,
  disposeIsolatedGame,
  normalizeExcludePaths,
  type IsolatedGame,
} from '../domain/engine/isolate.ts'
import {
  baselinePath,
  resolveBaselineDir,
  type BaselineMode,
  type FailOnNew,
} from '../domain/engine/baseline.ts'
import {
  formatSelfTestReport,
  runSelfTest,
  type SelfTestBaselineOptions,
  type SelfTestIsolation,
  type SelfTestReport,
  type SelfTestScenario,
  type SelfTestWindowState,
} from '../domain/engine/selftest.ts'
import { resolveGameRoot } from '../domain/identity.ts'
import { jobsFromContext, resolveEngine, sessionWorkspace, type EraJobOutcome, type EraJobSpec } from './game.ts'

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_TIMEOUT_MS = 600_000
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000
const DEFAULT_COMMAND_TIMEOUT_MS = 30_000
const MAX_STEPS = 200
const DEFAULT_OUTPUT_BYTES = 262_144
const RUNNING = new Set<string>()

const checkSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: { type: 'string' },
    ok: { type: 'boolean' },
    detail: { type: 'string' },
  },
} as const

const diagnosticSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { type: 'string' },
    severity: { type: 'number' },
    file: { type: 'string' },
    line: { type: 'number' },
    message: { type: 'string' },
  },
} as const

const baselineDiagnosticSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    kind: { type: 'string' },
    severity: { type: 'number' },
    file: { type: 'string' },
    line: { type: 'number' },
    message: { type: 'string' },
    count: { type: 'number' },
  },
} as const

const isolationSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    isolated: { type: 'boolean' },
    root: { type: 'string' },
    engine: { type: 'string' },
    copyDurationMs: { type: 'number' },
    cleanup: { type: 'string' },
    exclude: { type: 'array', items: { type: 'string' } },
    error: { type: 'string' },
  },
} as const

const baselineSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    mode: { type: 'string' },
    path: { type: 'string' },
    created: { type: 'boolean' },
    recreated: { type: 'boolean' },
    newDiagnostics: { type: 'array', items: baselineDiagnosticSchema },
    removedDiagnostics: { type: 'array', items: baselineDiagnosticSchema },
    newCount: { type: 'number' },
    removedCount: { type: 'number' },
    unchangedCount: { type: 'number' },
    error: { type: 'string' },
  },
} as const

const reportSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    scenario: { type: 'string' },
    ok: { type: 'boolean' },
    durationMs: { type: 'number' },
    pid: { type: 'number' },
    protocol: { type: 'number' },
    version: { type: 'string' },
    window: { type: 'string' },
    checks: { type: 'array', items: checkSchema },
    diagnostics: { type: 'array', items: diagnosticSchema },
    diagnosticsTotal: { type: 'number' },
    fatal: { type: 'string' },
    isolation: isolationSchema,
    baseline: baselineSchema,
    actions: { type: 'array', items: { type: 'string' } },
    retries: { type: 'number' },
    outputTail: { type: 'string' },
    exitCode: { type: 'number' },
    killed: { type: 'boolean' },
    analysisPath: { type: 'string' },
    diagnosticsPath: { type: 'string' },
    diagnosticsSource: { type: 'string' },
    note: { type: 'string' },
  },
} as const

function asScenario(value: unknown): SelfTestScenario {
  if (value === 'compile' || value === 'boot' || value === 'smoke' || value === 'fuzz') return value
  throw new EraEngineError('scenario 必须是 compile、boot、smoke 或 fuzz', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
}

function asBaselineMode(value: unknown, fallback: BaselineMode): BaselineMode {
  if (value === undefined) return fallback
  if (value === 'auto' || value === 'record' || value === 'compare' || value === 'off') return value
  throw new EraEngineError('baseline 必须是 auto、record、compare 或 off', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
}

function asFailOnNew(value: unknown): FailOnNew {
  if (value === undefined) return 'severe'
  if (value === 'none' || value === 'severe' || value === 'any') return value
  throw new EraEngineError('failOnNew 必须是 none、severe 或 any', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
}

function asExcludePaths(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
    throw new EraEngineError('exclude 必须是相对路径字符串数组', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  if (value.length > 20) {
    throw new EraEngineError('exclude 最多 20 项', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
  }
  try {
    return normalizeExcludePaths(value as string[])
  } catch (error) {
    throw new EraEngineError(
      error instanceof Error ? error.message : String(error),
      ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED,
    )
  }
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asOptionalInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function mapHideResult(result: HideWindowResult): { state: SelfTestWindowState; detail: string } {
  if (result.hidden) return { state: 'hidden', detail: `已隐藏 ${result.windows} 个窗口` }
  if (result.reason === 'non-windows') return { state: 'unsupported', detail: '当前平台不是 Windows' }
  return {
    state: 'failed',
    detail: result.detail === undefined ? (result.reason ?? '未知原因') : `${result.reason ?? '未知原因'}: ${result.detail}`,
  }
}

/**
 * Retry the window hide briefly after spawn. On a cold isolated copy the game
 * window may not exist yet when the first attempt runs; without this retry a
 * slow copy would report `no-visible-window` even though the window appears a
 * moment later.
 */
async function hideWithRetry(pid: number, attempts: number, timeoutMs = 5_000): Promise<HideWindowResult> {
  let last: HideWindowResult | undefined
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    last = await hideMainWindow(pid, { timeoutMs })
    if (last.hidden || last.reason === 'non-windows' || last.reason === 'process-exited') return last
    if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 250))
  }
  return last ?? {
    supported: false,
    hidden: false,
    windows: 0,
    handles: [],
    reason: 'no-visible-window',
    detail: '未执行隐藏',
  }
}

function compactReport(report: SelfTestReport): Record<string, unknown> {
  return {
    scenario: report.scenario,
    ok: report.ok,
    durationMs: report.durationMs,
    ...(report.pid === undefined ? {} : { pid: report.pid }),
    ...(report.protocol === undefined ? {} : { protocol: report.protocol }),
    ...(report.version === undefined ? {} : { version: report.version }),
    ...(report.window === undefined ? {} : { window: report.window }),
    checks: report.checks,
    diagnostics: report.diagnostics,
    diagnosticsTotal: report.diagnosticsTotal,
    ...(report.fatal === undefined ? {} : { fatal: report.fatal }),
    ...(report.isolation === undefined ? {} : { isolation: report.isolation }),
    ...(report.baseline === undefined ? {} : { baseline: report.baseline }),
    actions: report.actions,
    ...(report.retries === undefined ? {} : { retries: report.retries }),
    outputTail: report.outputTail,
    exitCode: report.exitCode ?? -1,
    killed: report.killed,
    ...(report.analysisPath === undefined ? {} : { analysisPath: report.analysisPath }),
    ...(report.diagnosticsPath === undefined ? {} : { diagnosticsPath: report.diagnosticsPath }),
    ...(report.diagnosticsSource === undefined ? {} : { diagnosticsSource: report.diagnosticsSource }),
    ...(report.note === undefined ? {} : { note: report.note }),
  }
}

/**
 * Register the `era_selftest` tool.
 * @param ctx - plugin context with `tools` and dsh jobs.
 * @param config - resolved plugin configuration.
 */
export function registerSelfTestTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_selftest',
    description:
      'Spawn Emuera in CliDebug mode, optionally hide its windows, run one bounded self-test '
      + '(compile / boot / smoke / fuzz), then quit and return a report. '
      + 'compile runs the parse mode and reads Analysis.log; boot checks hello/ready/state/screen/log; '
      + 'smoke performs one interaction; fuzz performs seeded random interactions. '
      + 'smoke/fuzz require allowProgress=true because they can advance the game and write saves. '
      + 'smoke/fuzz default to an isolated temporary copy so the real project stays read-only; '
      + 'compile can compare Analysis.log against a stored baseline and only fail on new Lv1/Lv2 diagnostics. '
      + 'Runbook: smoke/fuzz verify each action against a before/after snapshot of BOTH the waiting state and the screen; '
      + 'only when both are unchanged is the same action retried (bounded to 2 retries, each retry leaves a note in actions '
      + 'and the total in report.retries) — a busy engine keeps the previous waiting state, so state alone is not enough. '
      + 'The ready wait uses the epoch-aware wait API (events with seq > 0) when the session supports it. '
      + 'This is a hidden-window transitional mode, not true headless: it still needs an interactive desktop.',
    parameters: {
      scenario: { type: 'string', enum: ['compile', 'boot', 'smoke', 'fuzz'], description: 'Scenario to run; default boot' },
      steps: { type: 'number', description: 'fuzz steps, 1-200, default 12' },
      seed: { type: 'number', description: 'fuzz seed, default 1' },
      timeoutMs: { type: 'number', description: 'Total timeout in milliseconds, default 120000, max 600000' },
      allowProgress: { type: 'boolean', description: 'Required for smoke/fuzz: may advance the game and write saves' },
      hideWindow: { type: 'boolean', description: 'Hide engine windows after launch; default true' },
      isolate: { type: 'boolean', description: 'Run in a temporary copy; default true for smoke/fuzz, false for compile/boot' },
      keepCopy: { type: 'boolean', description: 'Keep the isolated copy for inspection; default false' },
      copySaves: { type: 'boolean', description: 'Copy sav/ into the isolated tree; default false (clean title)' },
      exclude: {
        type: 'array',
        items: { type: 'string' },
        description: 'Relative paths/directory prefixes omitted from the isolated copy (e.g. archive readme trees); implies isolate=true',
      },
      baseline: { type: 'string', enum: ['auto', 'record', 'compare', 'off'], description: 'compile baseline mode; default auto' },
      failOnNew: { type: 'string', enum: ['none', 'severe', 'any'], description: 'New diagnostics that fail compile; default severe (Lv1/Lv2)' },
      exe: { type: 'string', description: 'Optional engine file name or relative path inside the game root' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          jobId: { type: 'string' },
          report: reportSchema,
        },
      },
      render: (_args, value) => {
        const report = (value as { report: SelfTestReport }).report
        return [{ type: 'text', text: formatSelfTestReport(report) }]
      },
    },
    async execute(args, exec) {
      const scenario = asScenario(args.scenario ?? 'boot')
      const allowProgress = args.allowProgress === true
      if ((scenario === 'smoke' || scenario === 'fuzz') && !allowProgress) {
        throw new EraEngineError(
          `${scenario} 会点击/输入并可能推进剧情、写入 sav；请显式传 allowProgress=true`,
          ERA_ENGINE_ERROR_CODES.SELFTEST_PROGRESS_NOT_ALLOWED,
        )
      }

      const jobs = jobsFromContext(ctx)
      if (!jobs) throw new EraEngineError('后台任务服务不可用：当前 composition 未挂载 dsh jobs', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)

      const engine = await resolveEngine(config, asOptionalString(args.exe), sessionWorkspace(exec))
      const rootInfo = resolveGameRoot(config.gameRoot, sessionWorkspace(exec))
      if (!rootInfo) throw new EraEngineError('无法定位工程根', ERA_ENGINE_ERROR_CODES.ENGINE_NOT_FOUND)
      const gameRoot = rootInfo.root
      if (activeJobForExe(engine.filePath) !== undefined) {
        throw new EraEngineError('该引擎已在 era_game_start 会话中运行；先 quit 再自测', ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
      }

      const timeoutMs = clamp(asOptionalInt(args.timeoutMs), DEFAULT_TIMEOUT_MS, 5_000, MAX_TIMEOUT_MS)
      const commandTimeoutMs = Math.min(timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS)
      const steps = clamp(asOptionalInt(args.steps), 12, 1, MAX_STEPS)
      const seed = asOptionalInt(args.seed) ?? 1
      const hideWindow = args.hideWindow === undefined ? true : args.hideWindow === true
      const handshakeTimeout = Math.min(timeoutMs, DEFAULT_HANDSHAKE_TIMEOUT_MS)
      const requestedBaseline = asBaselineMode(args.baseline, scenario === 'compile' ? 'auto' : 'off')
      const baselineMode = scenario === 'compile' ? requestedBaseline : 'off'
      const failOnNew = asFailOnNew(args.failOnNew)
      const exclude = asExcludePaths(args.exclude)
      const explicitIsolate = args.isolate === undefined ? undefined : args.isolate === true
      if (explicitIsolate === false && exclude.length > 0) {
        throw new EraEngineError(
          'exclude 只在隔离副本中生效；请同时传 isolate=true，或去掉 isolate=false',
          ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED,
        )
      }
      const isolate = explicitIsolate
        ?? (scenario === 'smoke' || scenario === 'fuzz' || exclude.length > 0)
      const keepCopy = isolate && args.keepCopy === true
      const copySaves = args.copySaves === true
      const baselineScope = exclude.length === 0 ? '' : `exclude:${[...exclude].sort().join('|')}`

      let isolated: IsolatedGame | undefined
      let isolation: SelfTestIsolation | undefined
      let effectiveGameRoot = gameRoot
      let effectiveEnginePath = engine.filePath
      if (isolate) {
        try {
          isolated = await createIsolatedGame({
            gameRoot,
            enginePath: engine.filePath,
            copySaves,
            ...(exclude.length === 0 ? {} : { exclude }),
          })
          effectiveGameRoot = isolated.root
          effectiveEnginePath = isolated.enginePath
          isolation = {
            isolated: true,
            copyDurationMs: isolated.copyDurationMs,
            ...(exclude.length === 0 ? {} : { exclude }),
          }
        } catch (error) {
          throw new EraEngineError(
            `隔离副本创建失败：${error instanceof Error ? error.message : String(error)}`,
            ERA_ENGINE_ERROR_CODES.SELFTEST_ISOLATION_FAILED,
          )
        }
      }

      const runningKey = resolve(effectiveEnginePath).toLowerCase()
      if (RUNNING.has(runningKey)) {
        if (isolated !== undefined) await disposeIsolatedGame(isolated.root)
        throw new EraEngineError('同一引擎已有自测在运行', ERA_ENGINE_ERROR_CODES.SESSION_ENDED)
      }

      const analysisPath = join(dirname(effectiveEnginePath), 'Analysis.log')
      const consolePath = join(dirname(effectiveEnginePath), 'debug', 'console.log')
      // Emuera overwrites console.log each launch; the post-run dump is this
      // session's complete console output when the file is present.
      const consoleSource = await inspectConsoleLog(consolePath)
      const readConsoleLog = consoleSource?.read
      const baselineOptions: SelfTestBaselineOptions | undefined = baselineMode === 'off'
        ? undefined
        : {
            mode: baselineMode,
            path: baselinePath(resolveBaselineDir(config.baselineDir), gameRoot, engine.fileName, baselineScope),
            gameRoot,
            engineFile: engine.fileName,
            sourceRoot: effectiveGameRoot,
            failOnNew,
          }

      let closureSession: CliDebugSession | undefined
      let report: SelfTestReport | undefined
      let donePromise: Promise<EraJobOutcome> | undefined
      let isolationDisposed = false
      const lazySources: readonly EngineOutputSource[] = [
        { channel: 'stdout', read: from => closureSession?.outputSources[0]?.read(from) ?? { text: '', nextOffset: from, lossy: false } },
        { channel: 'stderr', read: from => closureSession?.outputSources[1]?.read(from) ?? { text: '', nextOffset: from, lossy: false } },
      ]

      const cleanupIsolation = async (): Promise<void> => {
        if (isolated === undefined || isolationDisposed) return
        isolationDisposed = true
        if (keepCopy) {
          isolation = {
            ...(isolation ?? { isolated: true }),
            cleanup: 'kept',
            root: isolated.root,
            engine: isolated.enginePath,
          }
          return
        }
        const result = await disposeIsolatedGame(isolated.root).catch(error => ({
          cleaned: false,
          error: error instanceof Error ? error.message : String(error),
        }))
        isolation = {
          ...(isolation ?? { isolated: true }),
          cleanup: result.cleaned ? 'deleted' : 'failed',
          ...(result.error === undefined ? {} : { error: result.error }),
        }
      }

      RUNNING.add(runningKey)
      let jobId = ''
      try {
        jobId = jobs.start({
          kind: 'era-selftest',
          label: `Emuera 自测：${scenario}`,
          owner: exec.agent?.id,
          toolCall: { callId: exec.callId, rootCallId: exec.rootCallId },
          outputLimitBytes: config.maxLogBytes ?? DEFAULT_OUTPUT_BYTES,
          output: lazySources,
          run: handle => {
            closureSession = CliDebugSession.spawn(effectiveEnginePath, scenario === 'compile' ? [effectiveGameRoot] : [])
            const session = closureSession
            handle.append(`自测进程已拉起：${engine.fileName}（PID ${session.pid ?? '等待 OS 分配'}）；场景：${scenario}${isolated === undefined ? '' : `；隔离副本：${effectiveGameRoot}`}`)

            donePromise = (async (): Promise<EraJobOutcome> => {
              let windowState: SelfTestWindowState = 'visible'
              let windowDetail = '未请求隐藏'
              try {
                if (scenario !== 'compile') await session.waitHello(handshakeTimeout)

                if (hideWindow) {
                  if (session.pid === undefined) {
                    windowState = 'failed'
                    windowDetail = 'PID 尚未分配'
                  } else {
                    const hidden = mapHideResult(await hideWithRetry(session.pid, scenario === 'compile' ? 2 : 24, scenario === 'compile' ? 45_000 : 5_000))
                    windowState = hidden.state
                    windowDetail = hidden.detail
                  }
                  handle.append(`窗口：${windowState}（${windowDetail}）`)
                }

                report = await runSelfTest(session, {
                  scenario,
                  steps,
                  seed,
                  timeoutMs,
                  commandTimeoutMs,
                  allowProgress,
                  ...(hideWindow ? { windowStatus: windowState } : {}),
                  analysisPath,
                  ...(readConsoleLog === undefined ? {} : { consolePath, readConsoleLog }),
                  ...(baselineOptions === undefined ? {} : { baseline: baselineOptions }),
                  ...(isolation === undefined ? {} : { isolation }),
                })
                handle.append(formatSelfTestReport(report))
                const failed = report.checks.filter(check => !check.ok).length
                return { status: report.ok ? 'completed' : 'failed', detail: `${failed} 项检查失败` }
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                handle.append(`自测异常：${message}`)
                try {
                  if (!session.isExited()) await session.quit(5_000)
                } catch {
                  // best-effort cleanup; the report below already records the failure
                }
                return { status: 'failed', detail: message }
              } finally {
                session.dispose()
              }
            })()

            return {
              done: donePromise,
              cancel: () => {
                void session.quit(1_000)
              },
            }
          },
        } satisfies EraJobSpec)

        if (!donePromise) throw new EraEngineError('后台任务启动后未创建自测任务', ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED)
        const outcome = await donePromise
        await cleanupIsolation()
        if (!report) {
          throw new EraEngineError(`自测未产生报告：${outcome.detail ?? outcome.status}`, ERA_ENGINE_ERROR_CODES.COMMAND_FAILED)
        }
        if (isolation !== undefined) report.isolation = isolation
        return { jobId, report: compactReport(report) }
      } catch (error) {
        if (error instanceof EraEngineError) throw error
        throw new EraEngineError(
          error instanceof Error ? error.message : String(error),
          ERA_ENGINE_ERROR_CODES.LAUNCH_FAILED,
        )
      } finally {
        RUNNING.delete(runningKey)
        await cleanupIsolation()
        closureSession?.dispose()
      }
    },
  }))
}
