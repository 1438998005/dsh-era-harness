/**
 * Manual self-test runner for a real Emuera install.
 *
 * Usage:
 *   node scripts/selftest-smoke.mjs --scenario boot --exe <exe> --game-root <dir>
 *   node scripts/selftest-smoke.mjs --scenario smoke --exe <exe> --game-root <dir> --allow-progress
 *   node scripts/selftest-smoke.mjs --scenario compile --exe <exe> --game-root <dir> --baseline auto
 *
 * Smoke/fuzz default to an isolated temporary copy. Use `--no-isolate` to run
 * against the real tree, `--keep-copy` to keep the copy, `--copy-saves` to start
 * from the current saves, and `--baseline record|compare|off --fail-on-new
 * none|severe|any` to control compile baseline behavior. Repeat `--exclude
 * <relative path>` to omit archive/readme trees from the copy (for example a
 * legacy readme folder that floods Analysis.log); using `--exclude` implies
 * isolation and gives the baseline a scope-specific file name.
 *
 * This script is intentionally outside the automatic test suite: it starts a
 * real engine and may write saves or Analysis.log. Prefer the default isolated copy.
 */

import { basename, dirname, join } from 'node:path'
import { CliDebugSession } from '../lib/domain/engine/clidebug.js'
import { createIsolatedGame, disposeIsolatedGame, normalizeExcludePaths } from '../lib/domain/engine/isolate.js'
import { inspectConsoleLog } from '../lib/domain/engine/consoleLog.js'
import { baselinePath, resolveBaselineDir } from '../lib/domain/engine/baseline.js'
import { runSelfTest, formatSelfTestReport } from '../lib/domain/engine/selftest.js'
import { hideMainWindow } from '../lib/domain/engine/window.js'

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`)
  if (index < 0) return fallback
  return process.argv[index + 1] ?? fallback
}

function args(name) {
  const values = []
  for (let index = 0; index < process.argv.length; index += 1) {
    if (process.argv[index] === `--${name}`) {
      const value = process.argv[index + 1]
      if (value !== undefined) values.push(value)
    }
  }
  return values
}

function flag(name) {
  return process.argv.includes(`--${name}`)
}

const scenario = arg('scenario', 'boot')
const exe = arg('exe', '')
const gameRoot = arg('game-root', exe === '' ? '' : dirname(exe))
const steps = Number.parseInt(arg('steps', '20'), 10)
const seed = Number.parseInt(arg('seed', '1'), 10)
const allowProgress = flag('allow-progress')
const noHide = flag('no-hide')
const timeoutMs = Number.parseInt(arg('timeout', '120000'), 10)
let exclude
try {
  exclude = normalizeExcludePaths(args('exclude'))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(2)
}
const noIsolate = flag('no-isolate')
if (noIsolate && exclude.length > 0) {
  console.error('--exclude 只在隔离副本中生效，不能与 --no-isolate 同时使用')
  process.exit(2)
}
const isolate = noIsolate
  ? false
  : flag('isolate') || scenario === 'smoke' || scenario === 'fuzz' || exclude.length > 0
const keepCopy = flag('keep-copy')
const copySaves = flag('copy-saves')
const baselineMode = arg('baseline', scenario === 'compile' ? 'auto' : 'off')
const failOnNew = arg('fail-on-new', 'severe')
const baselineDir = resolveBaselineDir(arg('baseline-dir', ''))

if (!['auto', 'record', 'compare', 'off'].includes(baselineMode)) {
  console.error(`unknown baseline mode: ${baselineMode}`)
  process.exit(2)
}
if (!['none', 'severe', 'any'].includes(failOnNew)) {
  console.error(`unknown fail-on-new: ${failOnNew}`)
  process.exit(2)
}

if (exe === '' || gameRoot === '') {
  console.error('usage: node scripts/selftest-smoke.mjs --scenario boot --exe <exe> --game-root <dir> [--allow-progress] [--no-hide] [--exclude <relative path>]...')
  process.exit(2)
}
if (!['compile', 'boot', 'smoke', 'fuzz'].includes(scenario)) {
  console.error(`unknown scenario: ${scenario}`)
  process.exit(2)
}

let isolated
let isolation
let effectiveExe = exe
let effectiveGameRoot = gameRoot
if (isolate) {
  isolated = await createIsolatedGame({ gameRoot, enginePath: exe, copySaves, ...(exclude.length === 0 ? {} : { exclude }) })
  effectiveExe = isolated.enginePath
  effectiveGameRoot = isolated.root
  isolation = {
    isolated: true,
    copyDurationMs: isolated.copyDurationMs,
    ...(exclude.length === 0 ? {} : { exclude }),
  }
  console.error(`isolated: ${effectiveGameRoot} (${isolated.copyDurationMs}ms)`)
  if (exclude.length > 0) console.error(`excluded: ${exclude.join('、')}`)
}

const baselineScope = exclude.length === 0 ? '' : `exclude:${[...exclude].sort().join('|')}`
const baselineOptions = scenario === 'compile' && baselineMode !== 'off'
  ? {
      mode: baselineMode,
      path: baselinePath(baselineDir, gameRoot, basename(exe), baselineScope),
      gameRoot,
      engineFile: basename(exe),
      sourceRoot: effectiveGameRoot,
      failOnNew,
    }
  : undefined

const consolePath = join(dirname(effectiveExe), 'debug', 'console.log')
const consoleSource = await inspectConsoleLog(consolePath)
const readConsoleLog = consoleSource?.read

const session = CliDebugSession.spawn(effectiveExe, scenario === 'compile' ? [effectiveGameRoot] : [])
let report
try {
  let windowStatus = 'visible'
  if (scenario !== 'compile') await session.waitHello(30_000)

  if (!noHide && session.pid !== undefined) {
    const hideTimeoutMs = scenario === 'compile' ? 45_000 : 5_000
    const hideAttempts = scenario === 'compile' ? 2 : 24
    let hidden = await hideMainWindow(session.pid, { timeoutMs: hideTimeoutMs })
    for (let attempt = 0; attempt < hideAttempts - 1 && !hidden.hidden && hidden.reason !== 'non-windows' && hidden.reason !== 'process-exited'; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 250))
      hidden = await hideMainWindow(session.pid, { timeoutMs: hideTimeoutMs })
    }
    windowStatus = hidden.hidden ? 'hidden' : hidden.reason === 'non-windows' ? 'unsupported' : 'failed'
    console.error(`window: ${windowStatus} (${hidden.reason ?? 'ok'}, ${hidden.windows} windows)`)
  }

  report = await runSelfTest(session, {
    scenario,
    steps,
    seed,
    timeoutMs,
    allowProgress,
    ...(noHide ? {} : { windowStatus }),
    analysisPath: join(dirname(effectiveExe), 'Analysis.log'),
    ...(readConsoleLog === undefined ? {} : { consolePath, readConsoleLog }),
    ...(baselineOptions === undefined ? {} : { baseline: baselineOptions }),
    ...(isolation === undefined ? {} : { isolation }),
  })
} catch (error) {
  console.error(`selftest failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
  process.exitCode = 1
} finally {
  session.dispose()
}

if (isolated !== undefined) {
  if (keepCopy) {
    isolation = { ...(isolation ?? { isolated: true }), cleanup: 'kept', root: isolated.root, engine: isolated.enginePath }
  } else {
    const cleanup = await disposeIsolatedGame(isolated.root).catch(error => ({
      cleaned: false,
      error: error instanceof Error ? error.message : String(error),
    }))
    isolation = {
      ...(isolation ?? { isolated: true }),
      cleanup: cleanup.cleaned ? 'deleted' : 'failed',
      ...(cleanup.error === undefined ? {} : { error: cleanup.error }),
    }
  }
}

if (report !== undefined) {
  if (isolation !== undefined) report.isolation = isolation
  console.log(formatSelfTestReport(report))
  console.log(JSON.stringify(report))
}
if (report !== undefined && !report.ok) process.exitCode = 1
