/**
 * One-click eraTW updater tools: `era_update_check`, `era_update_apply` and
 * `era_update_rollback`. Check is read-only; apply/rollback write inside the
 * game root and are always routed through the approval gate (even when
 * `requireWriteApproval` is false), unless `dryRun` is requested.
 *
 * @module dsh-era-harness/tools/update
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { Config } from '../config.ts'
import { resolveGameRoot } from '../domain/identity.ts'
import { applyUpdate, checkForUpdate, rollbackUpdate } from '../domain/update/apply.ts'
import { UPDATE_ERROR_CODES, UpdateError } from '../domain/update/errors.ts'
import { createUpdateSource, type UpdateSource } from '../domain/update/source.ts'
import { readUpdateState } from '../domain/update/state.ts'
import type {
  UpdateApplyReport,
  UpdateConflict,
  UpdateConflictReason,
  UpdatePlan,
  UpdateRollbackReport,
  UpdateSourceDescriptor,
} from '../domain/update/types.ts'

const MAX_RENDERED_PATHS = 15

function errorOf(error: unknown): { code: string; message: string } {
  if (error instanceof UpdateError) return { code: error.code, message: error.message }
  return { code: UPDATE_ERROR_CODES.IO, message: error instanceof Error ? error.message : String(error) }
}

function resolveRoot(exec: { agent?: { session?: { header?: { cwd?: string } } } }, config: Config): string {
  const workspace = exec.agent?.session?.header?.cwd
  const resolved = resolveGameRoot(config.gameRoot, typeof workspace === 'string' ? workspace : undefined)
  if (resolved === undefined) {
    throw new UpdateError(
      UPDATE_ERROR_CODES.NO_ROOT,
      '还没有确定游戏目录：请在插件配置里填写 gameRoot，或把 dsh 会话工作区设为 eraTW 游戏目录后重试。',
    )
  }
  return resolved.root
}

interface SourceArgs {
  source?: string
  localPath?: string
  branch?: string
}

async function openSource(gameRoot: string, args: SourceArgs): Promise<UpdateSource> {
  let previous: UpdateSourceDescriptor | undefined
  const localPath = typeof args.localPath === 'string' && args.localPath.trim() !== '' ? args.localPath.trim() : undefined
  if (localPath === undefined) {
    const state = await readUpdateState(gameRoot)
    previous = state?.source
  }
  const options: {
    gameRoot: string
    source?: string
    localPath?: string
    branch?: string
    previous?: UpdateSourceDescriptor
  } = { gameRoot }
  if (typeof args.source === 'string' && args.source.trim() !== '') options.source = args.source.trim()
  if (localPath !== undefined) options.localPath = localPath
  if (typeof args.branch === 'string' && args.branch.trim() !== '') options.branch = args.branch.trim()
  if (previous !== undefined) options.previous = previous
  return createUpdateSource(options)
}

async function disposeSource(source: UpdateSource): Promise<void> {
  try {
    await source.dispose?.()
  } catch {
    // Temp cache cleanup is best-effort.
  }
}

function sourceLabel(source: UpdateSourceDescriptor): string {
  if (source.kind === 'gitgud') {
    const branch = source.branch !== undefined ? `，分支 ${source.branch}` : ''
    return `GitGud 社区版（${source.url ?? 'https://gitgud.io'}${branch}）`
  }
  return `本地${source.kind === 'tar' ? '压缩包' : '目录'}：${source.path ?? '（未知路径）'}`
}

function reasonLabel(reason: UpdateConflictReason): string {
  switch (reason) {
    case 'local-modified': return '本地改过，社区版也改了'
    case 'deleted-locally': return '本地删了，社区版有内容'
    case 'local-created': return '本地新建了同名文件，社区版也有'
    case 'deleted-upstream': return '本地改过，社区版删除了'
  }
}

function pathBlock(title: string, paths: readonly string[]): string[] {
  if (paths.length === 0) return []
  const shown = paths.slice(0, MAX_RENDERED_PATHS).map(path => `  - ${path}`)
  if (paths.length > MAX_RENDERED_PATHS) shown.push(`  - ……还有 ${paths.length - MAX_RENDERED_PATHS} 个`)
  return [`${title}（${paths.length}）：`, ...shown]
}

function renderPlan(plan: UpdatePlan): string {
  const summary = plan.summary
  const version = `${plan.currentVersion ?? '未知'}${plan.gameVersion !== undefined && plan.gameVersion !== plan.currentVersion ? ` → ${plan.gameVersion}` : ''}`
  const lines: string[] = [
    `更新源：${sourceLabel(plan.source)}`,
    `游戏目录：${plan.gameRoot}`,
    `版本：${version}`,
    `计划摘要：新增 ${summary.added} · 更新 ${summary.updated} · 删除 ${summary.deleted} · 冲突 ${summary.conflicts} · 未变 ${summary.unchanged} · 受保护跳过 ${summary.protectedSkipped}`,
  ]
  lines.push(...pathBlock('将新增', plan.added))
  lines.push(...pathBlock('将更新', plan.updated))
  lines.push(...pathBlock('将删除', plan.deleted))
  if (plan.conflicts.length > 0) {
    const shown = plan.conflicts.slice(0, MAX_RENDERED_PATHS).map(conflict => `  - ${conflict.path}（${reasonLabel(conflict.reason)}）`)
    if (plan.conflicts.length > MAX_RENDERED_PATHS) shown.push(`  - ……还有 ${plan.conflicts.length - MAX_RENDERED_PATHS} 个`)
    lines.push(`冲突（${plan.conflicts.length}，需要逐个决定 mine 保留本地 / theirs 用社区版）：`, ...shown)
  }
  lines.push(`计划指纹（planHash）：${plan.planHash}`)
  return lines.join('\n')
}

function renderReport(report: UpdateApplyReport): string {
  const lines = [report.message]
  if (report.dryRun === true) lines.push(`计划摘要：${renderPlan(report.plan)}`)
  if (report.backupDir !== undefined) lines.push(`备份目录：${report.backupDir}`)
  if (report.dryRun !== true) lines.push(`写入 ${report.written} · 删除 ${report.deleted} · 处理冲突 ${report.conflictsResolved}`)
  return lines.join('\n')
}

function renderRollback(report: UpdateRollbackReport): string {
  return `${report.message}\n备份目录：${report.backupDir}\n还原 ${report.restored} · 移除 ${report.removed} · 状态：${report.stateRestored}`
}

const sourceParameters = {
  source: {
    type: 'string' as const,
    enum: ['gitgud', 'local'] as const,
    description: '可选：更新源类型。gitgud=社区仓库（默认），local=离线本地目录或 .tar.gz；给了 localPath 时自动按本地处理',
  },
  localPath: {
    type: 'string' as const,
    description: '可选：离线更新源的绝对路径（解压好的 eraTW 文件夹，或 .tar.gz 压缩包）；.zip 请先解压',
  },
  branch: {
    type: 'string' as const,
    description: '可选：GitGud 分支名，默认 develop',
  },
}

/** Register `era_update_check`, `era_update_apply`, `era_update_rollback`. */
export function registerUpdateTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_update_check',
    description:
      '检查 eraTW 社区版更新（只读，不写盘）：对比上次基线、本地文件与上游快照，返回新增/更新/删除/冲突/受保护跳过的计划与 planHash。'
      + '默认检查 GitGud 社区仓库；也可传 localPath（离线目录或 .tar.gz）离线检查。',
    parameters: {
      ...sourceParameters,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          code: { type: 'string' },
          message: { type: 'string' },
          gameRoot: { type: 'string' },
          plan: { type: 'object', additionalProperties: true },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: `${value.message ?? 'era_update_check 调用失败'}（${value.code ?? 'error'}）` }]
        const plan = value.plan as unknown as UpdatePlan | undefined
        if (plan === undefined) return [{ type: 'text', text: value.message ?? '检查完成。' }]
        return [{ type: 'text', text: `${value.message ?? '检查完成。'}\n\n${renderPlan(plan)}` }]
      },
    },
    async execute(args, exec) {
      let source: UpdateSource | undefined
      try {
        const gameRoot = resolveRoot(exec, config)
        source = await openSource(gameRoot, args)
        const plan = await checkForUpdate({ gameRoot, source })
        const summary = plan.summary
        const message = summary.conflicts > 0
          ? `检查完成：有 ${summary.added + summary.updated + summary.deleted} 处更新、${summary.conflicts} 个冲突需要先决定。`
          : `检查完成：新增 ${summary.added}、更新 ${summary.updated}、删除 ${summary.deleted}。`
        return { ok: true, action: 'check', message, gameRoot, plan: plan as unknown as Record<string, JsonValue> }
      } catch (error) {
        const detail = errorOf(error)
        return { ok: false, action: 'check', code: detail.code, message: detail.message }
      } finally {
        if (source !== undefined) await disposeSource(source)
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_update_apply',
    description:
      '应用 eraTW 更新（写盘）：先备份到 _备份/update_backup_*，再逐文件原子写入，最后更新基线。'
      + '有冲突时必须用 resolutions（{路径: "mine"|"theirs"}）逐个决定，否则返回 NEEDS_RESOLUTION；'
      + '可传 expectedPlanHash 确保按刚才 check 的计划执行；dryRun=true 只预演不写盘。正式应用始终会弹审批（即使权限全开）。',
    parameters: {
      ...sourceParameters,
      expectedPlanHash: {
        type: 'string' as const,
        description: '可选：era_update_check 返回的 planHash；与当前重新计算的计划不一致时拒绝执行，避免计划过期',
      },
      resolutions: {
        type: 'object' as const,
        additionalProperties: true,
        description: '可选：冲突决议映射，键是相对路径，值是 "mine"（保留本地）或 "theirs"（用社区版）',
      },
      dryRun: {
        type: 'boolean' as const,
        description: '可选：true 时只做检查与预演报告，不创建备份、不写盘、不弹审批',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          code: { type: 'string' },
          message: { type: 'string' },
          gameRoot: { type: 'string' },
          report: { type: 'object', additionalProperties: true },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: `${value.message ?? 'era_update_apply 调用失败'}（${value.code ?? 'error'}）` }]
        const report = value.report as unknown as UpdateApplyReport | undefined
        if (report === undefined) return [{ type: 'text', text: value.message ?? '更新完成。' }]
        return [{ type: 'text', text: renderReport(report) }]
      },
    },
    async execute(args, exec) {
      let source: UpdateSource | undefined
      try {
        const gameRoot = resolveRoot(exec, config)
        source = await openSource(gameRoot, args)
        const options: {
          gameRoot: string
          source: UpdateSource
          expectedPlanHash?: string
          resolutions?: Record<string, unknown>
          dryRun?: boolean
        } = { gameRoot, source }
        if (typeof args.expectedPlanHash === 'string' && args.expectedPlanHash.trim() !== '') {
          options.expectedPlanHash = args.expectedPlanHash.trim()
        }
        if (args.resolutions !== undefined && typeof args.resolutions === 'object' && args.resolutions !== null && !Array.isArray(args.resolutions)) {
          options.resolutions = args.resolutions as Record<string, unknown>
        }
        if (args.dryRun === true) options.dryRun = true
        const report = await applyUpdate(options)
        return { ok: true, action: args.dryRun === true ? 'dryRun' : 'apply', message: report.message, gameRoot, report: report as unknown as Record<string, JsonValue> }
      } catch (error) {
        const detail = errorOf(error)
        return { ok: false, action: args.dryRun === true ? 'dryRun' : 'apply', code: detail.code, message: detail.message }
      } finally {
        if (source !== undefined) await disposeSource(source)
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'era_update_rollback',
    description:
      '撤销一次 eraTW 更新（写盘）：默认用 _备份 下最新的 update_backup_*，按 manifest 还原被覆盖/删除的原文件、'
      + '移除更新新增的文件，并把 .era-harness/update-state.json 恢复为更新前状态。dryRun=true 只预演。'
      + '正式回滚始终会弹审批（即使权限全开）。',
    parameters: {
      backupDir: {
        type: 'string' as const,
        description: '可选：指定备份目录（_备份/update_backup_... 或绝对路径，必须在游戏的 _备份 目录内）；省略用最新备份',
      },
      dryRun: {
        type: 'boolean' as const,
        description: '可选：true 时只预演回滚内容，不写盘、不弹审批',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          code: { type: 'string' },
          message: { type: 'string' },
          gameRoot: { type: 'string' },
          report: { type: 'object', additionalProperties: true },
        },
      },
      render: (_args, value) => {
        if (value.ok !== true) return [{ type: 'text', text: `${value.message ?? 'era_update_rollback 调用失败'}（${value.code ?? 'error'}）` }]
        const report = value.report as unknown as UpdateRollbackReport | undefined
        if (report === undefined) return [{ type: 'text', text: value.message ?? '回滚完成。' }]
        return [{ type: 'text', text: renderRollback(report) }]
      },
    },
    async execute(args, exec) {
      try {
        const gameRoot = resolveRoot(exec, config)
        const options: { gameRoot: string; backupDir?: string; dryRun?: boolean } = { gameRoot }
        if (typeof args.backupDir === 'string' && args.backupDir.trim() !== '') options.backupDir = args.backupDir.trim()
        if (args.dryRun === true) options.dryRun = true
        const report = await rollbackUpdate(options)
        return { ok: true, action: args.dryRun === true ? 'dryRun' : 'rollback', message: report.message, gameRoot, report: report as unknown as Record<string, JsonValue> }
      } catch (error) {
        const detail = errorOf(error)
        return { ok: false, action: args.dryRun === true ? 'dryRun' : 'rollback', code: detail.code, message: detail.message }
      }
    },
  }))
}

export type { UpdateConflict }