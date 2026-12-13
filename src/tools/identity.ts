/**
 * `era_identity`: report the current writable-scope identity and classify a
 * path. Read-only by design — a model must never be able to switch itself into
 * the unrestricted preset.
 *
 * @module dsh-era-harness/tools/identity
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { Config } from '../config.ts'
import type { EraPathKind } from '../domain/identity.ts'
import { classifyEraPath, effectiveGameRoot, identityDescriptor } from '../domain/identity.ts'

/** Canonical status payload, also used by tests. */
export interface IdentityReport {
  /** Current mode id. */
  mode: string
  /** Human label. */
  label: string
  /** Short label. */
  short: string
  /** One-line scope summary. */
  scope: string
  /** Whether `gameRoot` is configured. */
  gameRootConfigured: boolean
  /** `config`, `inferred` from an ERB path, or `none`. */
  rootSource: string
  /** Root actually used for classification. */
  resolvedRoot: string
  /** Explicit persona roots, if any. */
  personaRoots: string[]
  /** Classified path, or empty when none was supplied. */
  path: string
  /** `self` / `persona` / `outside`, or empty when no path was supplied. */
  pathKind: string
}

/** Chinese label for a path kind. */
export function pathKindLabel(kind: EraPathKind): string {
  if (kind === 'persona') return '口上侧'
  if (kind === 'self') return '本体侧'
  return '工程根之外'
}

/**
 * Build the status payload.
 * @param config - resolved plugin configuration.
 * @param targetPath - optional path to classify.
 * @returns the report.
 */
export function buildIdentityReport(config: Config, targetPath?: string): IdentityReport {
  const descriptor = identityDescriptor(config.identity)
  const resolvedRoot = effectiveGameRoot(config.gameRoot, targetPath ?? '')
  const report: IdentityReport = {
    mode: descriptor.id,
    label: descriptor.label,
    short: descriptor.short,
    scope: descriptor.scope,
    gameRootConfigured: config.gameRoot !== '',
    rootSource: config.gameRoot !== '' ? 'config' : (resolvedRoot !== '' ? 'inferred' : 'none'),
    resolvedRoot,
    personaRoots: [...config.personaRoots],
    path: '',
    pathKind: '',
  }
  if (targetPath !== undefined) {
    report.path = targetPath
    report.pathKind = classifyEraPath(resolvedRoot, targetPath, config.personaRoots)
  }
  return report
}

/**
 * Render the report for the model.
 * @param report - status payload.
 * @returns compact text lines.
 */
export function formatIdentityReport(report: IdentityReport): string {
  const lines = [
    `当前身份：${report.label}（${report.mode}）`,
    `可写范围：${report.scope}`,
  ]
  lines.push(report.gameRootConfigured
    ? `gameRoot：已配置（${report.resolvedRoot}），工程根之外一律拒绝`
    : report.rootSource === 'inferred'
      ? `gameRoot：未配置，已从 ERB 路径自动识别为 ${report.resolvedRoot}`
      : 'gameRoot：未配置且无法从路径识别（先配置 gameRoot，或传入一个位于 ERB 目录下的路径）')
  lines.push(report.personaRoots.length > 0
    ? `口上目录（显式）：${report.personaRoots.join('、')}`
    : '口上目录：未显式配置，按相对路径中的 口上 / KOJO / koujou 段与 KOJO* 文件名自动识别')

  if (report.path !== '') {
    const kind = report.pathKind as EraPathKind
    lines.push('', `路径：${report.path}`, `归属：${pathKindLabel(kind)}`)
    if (kind === 'outside') {
      lines.push('该路径不在工程根内，era 写盘工具会以 ERA_OUT_OF_SCOPE 拒绝。')
    } else if (report.mode === 'unrestricted') {
      lines.push('权限全开：可直接写；仍会备份并输出 diff。')
    } else if (report.pathKind !== report.mode) {
      lines.push('该路径属于另一侧：真写会转人工确认，dryRun 不受影响。')
    } else {
      lines.push('该路径属于当前身份：真写仍按当前配置的审批档位处理。')
    }
  }
  return lines.join('\n')
}

/**
 * Register the identity status tool.
 * @param ctx - plugin context with the `tools` service injected.
 * @param config - resolved plugin configuration.
 */
export function registerIdentityTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'era_identity',
    description:
      'Report the current Era identity (write scope) and optionally classify a path. '
      + 'Read-only: it never changes the identity. The mode is chosen by the session preset '
      + '(本体侧 / 口上侧 / 权限全开). Use it before a write when unsure which side a file belongs to.',
    parameters: {
      path: { type: 'string', description: 'Optional absolute path to classify' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          mode: { type: 'string' },
          label: { type: 'string' },
          short: { type: 'string' },
          scope: { type: 'string' },
          gameRootConfigured: { type: 'boolean' },
          rootSource: { type: 'string' },
          resolvedRoot: { type: 'string' },
          personaRoots: { type: 'array', items: { type: 'string' } },
          path: { type: 'string' },
          pathKind: { type: 'string' },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: formatIdentityReport(value as IdentityReport),
      }],
    },
    async execute(args) {
      return buildIdentityReport(config, args.path)
    },
  }))
}
