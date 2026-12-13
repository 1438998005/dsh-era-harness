/**
 * Write-scope and identity policy for era tools.
 *
 * Two layers, deliberately separated:
 *
 * 1. `tools/pre-execute` can turn a cross-identity or unapproved write into an
 *    `ask`, so the user can approve it. This is the same job the original
 *    era-harness identity bar did: the write is not forbidden, it needs a human.
 * 2. `ctx.tools.guard()` is a monotonic hard boundary: no era tool may reach
 *    outside the configured project root. A guard has no `allow` result, so a
 *    later listener cannot turn its denial back into permission.
 *
 * Identity never hard-denies inside the root. That distinction matters: a
 * persona-side author must be able to touch a system file after explicit
 * approval, or the workflow stalls exactly like the old plugin's update merge.
 *
 * @module dsh-era-harness/policy
 */

import { isAbsolute, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { PreToolDecision, ToolExecution, ToolGuardDenial } from '@deepseek-ai/dsh-tools'
import type { Config } from './config.ts'
import {
  classifyEraPath,
  effectiveGameRoot,
  gameRootSourceLabel,
  identityDescriptor,
  resolveGameRoot,
} from './domain/identity.ts'
import { isInsideRoot } from './domain/path.ts'

export { isInsideRoot } from './domain/path.ts'

/** Tools owned by this plugin; everything else is out of scope for the guard. */
const OWNED_PREFIX = 'era_'

/** The only write tool today. Future write tools can join this set. */
const WRITE_TOOLS = new Set(['era_edit_erb', 'era_undo_edit'])

/** Process-spawning tools: the approval boundary is before the child exists. */
const GAME_START_TOOLS = new Set(['era_game_start', 'era_selftest'])

/**
 * Read one string field from parsed tool arguments.
 */
function stringArg(exec: Readonly<ToolExecution>, key: string): string | undefined {
  const value = (exec.arguments as Record<string, unknown> | undefined)?.[key]
  return typeof value === 'string' ? value : undefined
}

/** Read one boolean field from parsed tool arguments. */
function booleanArg(exec: Readonly<ToolExecution>, key: string): boolean | undefined {
  const value = (exec.arguments as Record<string, unknown> | undefined)?.[key]
  return typeof value === 'boolean' ? value : undefined
}

/** Read one finite number field from parsed tool arguments. */
function numberArg(exec: Readonly<ToolExecution>, key: string): number | undefined {
  const value = (exec.arguments as Record<string, unknown> | undefined)?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Read one string-array field from parsed tool arguments. */
function stringArrayArg(exec: Readonly<ToolExecution>, key: string): string[] {
  const value = (exec.arguments as Record<string, unknown> | undefined)?.[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** Session working directory from the tool execution context, when present. */
function sessionWorkspace(exec: Readonly<ToolExecution>): string | undefined {
  return exec.agent?.session?.header?.cwd
}

/**
 * Approval gate for spawning the Emuera process.
 *
 * A real engine launch is a process-side effect, even when the model later only
 * reads screen/state. It may create or update saves and lazy-loading caches, so
 * the approval prompt must appear before any child process exists.
 *
 * The reason names the project root and where it came from: a configured
 * `gameRoot`, or the session workspace that `era_game_start` falls back to.
 */
export function evaluateGameGate(exec: Readonly<ToolExecution>, config: Config): PreToolDecision | undefined {
  if (!GAME_START_TOOLS.has(exec.name)) return undefined
  const exe = stringArg(exec, 'exe')
  const resolved = resolveGameRoot(config.gameRoot, sessionWorkspace(exec))
  const isSelfTest = exec.name === 'era_selftest'
  let lines: string[]

  if (isSelfTest) {
    const scenario = stringArg(exec, 'scenario') ?? 'boot'
    const allowProgress = booleanArg(exec, 'allowProgress') === true
    // An invalid smoke/fuzz request never reaches process creation; let the tool
    // reject it without showing a misleading "will spawn" approval prompt.
    if ((scenario === 'smoke' || scenario === 'fuzz') && !allowProgress) return undefined
    const hideWindow = booleanArg(exec, 'hideWindow') !== false
    const exclude = stringArrayArg(exec, 'exclude')
    const isolate = booleanArg(exec, 'isolate') ?? (scenario === 'smoke' || scenario === 'fuzz' || exclude.length > 0)
    const keepCopy = isolate && booleanArg(exec, 'keepCopy') === true
    const baseline = stringArg(exec, 'baseline') ?? (scenario === 'compile' ? 'auto' : 'off')
    lines = [
      `启动确认：将拉起 Emuera 并自动执行 ${scenario} 自测。`,
      isolate
        ? '自测在临时隔离副本中运行：真实工程只读，副本内的点击/输入/sav 写入不会回写工程。'
        : '自测直接操作真实工程：compile 会写入 Analysis.log，boot 可能更新 sav/懒加载缓存，'
          + 'smoke/fuzz 会点击/输入并可能推进剧情、写入 sav。',
      `隔离副本：${isolate ? `是${keepCopy ? '（运行后保留）' : '（运行后删除）'}` : '否'}`,
      ...(exclude.length === 0 ? [] : [`排除项：${exclude.join('、')}`]),
      `窗口：${hideWindow ? '启动后隐藏（ShowWindow SW_HIDE）' : '保持可见'}`,
      `推进剧情：${allowProgress ? '允许' : '不允许'}`,
    ]
    if (scenario === 'compile') lines.push(`基线：${baseline}（新增 Lv1/Lv2 默认判失败）`)
  } else {
    lines = [
      '启动确认：将拉起 Emuera CliDebug 后台调试会话。',
      '引擎可能读取工程文件，并可能写入 sav、日志或懒加载缓存；批准后才启动，拒绝则不会创建进程。',
    ]
  }

  if (exe !== undefined) lines.push(`指定引擎：${exe}`)
  if (resolved) {
    const origin = resolved.source === 'workspace' ? '；gameRoot 未配置' : ''
    lines.push(`工程根：${resolved.root}（来源：${gameRootSourceLabel(resolved.source)}${origin}）`)
  } else {
    lines.push('工程根：未确定（gameRoot 未配置，且当前会话没有工作目录）——启动会以 ERA_ENGINE_NOT_FOUND 结束。')
    lines.push('两条出路：① 把 dsh 工作区设为游戏目录；② 在 preset 配置 gameRoot。')
  }
  return { kind: 'ask', reason: lines.join('\n') }
}

/**
 * Build the pre-execute gate for real ERB writes.
 *
 * Returns `undefined` when the call needs no extra gate; otherwise an `ask`
 * decision with a reason the user can act on. A `dryRun` never asks, because it
 * writes nothing and is the recommended first step.
 *
 * @param exec - the pending call.
 * @param config - resolved plugin configuration.
 * @returns an ask decision, or undefined.
 */
export function evaluateWriteGate(
  exec: Readonly<ToolExecution>,
  config: Config,
): PreToolDecision | undefined {
  if (!WRITE_TOOLS.has(exec.name)) return undefined
  // Only the edit tool has a real dry-run mode. `era_undo_edit` ignores an
  // extra `dryRun` field, so treating it as a dry run would create an approval
  // bypass.
  if (exec.name === 'era_edit_erb' && booleanArg(exec, 'dryRun') === true) return undefined

  const target = stringArg(exec, 'path')
  if (target === undefined) return undefined
  const root = effectiveGameRoot(config.gameRoot, target)
  if (root === '') return undefined

  const pathKind = classifyEraPath(root, target, config.personaRoots)
  if (pathKind === 'outside') return undefined // the guard owns this hard denial

  const identity = identityDescriptor(config.identity)
  const crossScope =
    (config.identity === 'self' && pathKind === 'persona')
    || (config.identity === 'persona' && pathKind === 'self')

  if (!crossScope && !config.requireWriteApproval) return undefined

  const side = pathKind === 'persona' ? '口上侧' : '本体侧'
  const crossing = crossScope
    ? `跨身份写入：当前是「${identity.label}」，目标是「${side}」。`
    : `写盘确认：当前是「${identity.label}」，目标属于「${side}」。`
  const startLine = numberArg(exec, 'startLine')
  const lineCount = numberArg(exec, 'lineCount')
  const range = startLine === undefined
    ? ''
    : `\n行区间：${startLine}${lineCount !== undefined ? `（${lineCount} 行）` : ''}`
  const reason = `${crossing}${range}\n`
    + `文件：${target}\n`
    + '批准后仍会先备份、再原子写入；拒绝则不会改动磁盘。'

  return { kind: 'ask', reason }
}

/**
 * Deny era tool calls that reach outside the configured project root.
 * @param exec - the pending call.
 * @param config - resolved plugin configuration.
 * @returns a denial, or undefined to leave the call allowed.
 */
export function evaluateEraScope(exec: Readonly<ToolExecution>, config: Config): ToolGuardDenial | undefined {
  if (!exec.name.startsWith(OWNED_PREFIX)) return undefined
  // `era_identity` is read-only and must be able to answer "outside the root"
  // instead of being denied before it can classify the path.
  if (exec.name === 'era_identity') return undefined

  // `era_profile` takes a directory as `root`, not `path`; leaving it
  // unguarded would let a configured root be bypassed with an arbitrary tree.
  // `era_game_start` and `era_selftest` take an engine name/path as `exe`.
  let target: string | undefined
  if (exec.name === 'era_profile') target = stringArg(exec, 'root')
  else if (exec.name === 'era_game_start' || exec.name === 'era_selftest') target = stringArg(exec, 'exe')
  else target = stringArg(exec, 'path')
  if (target === undefined) return undefined
  const root = effectiveGameRoot(config.gameRoot, target)
  if (root === '') return undefined
  const resolvedTarget = isAbsolute(target) ? target : resolve(root, target)
  if (isInsideRoot(root, resolvedTarget)) return undefined

  return {
    reason: `${exec.name} may only touch files inside the configured era project root (${root}).`,
    info: { name: 'EraScopeError', code: 'ERA_OUT_OF_SCOPE' },
  }
}

/**
 * Install the policy on the calling scope.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerPolicy(ctx: Context, config: Config): void {
  ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = await next()
    if (decision.kind !== 'allow') return decision
    return evaluateGameGate(exec, config) ?? evaluateWriteGate(exec, config) ?? decision
  })
  ctx.tools.guard(exec => evaluateEraScope(exec, config))
}
