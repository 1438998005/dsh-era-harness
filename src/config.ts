/**
 * Plugin configuration for the era preset's tools.
 * @module dsh-era-harness/config
 */

import Schema from '@deepseek-ai/schemastery'
import type { EraIdentityMode } from './domain/identity.ts'

/** Runtime configuration resolved by the Loader from the preset row. */
export interface Config {
  /**
   * 你的 eraTW 工程根目录（含 `ERB/` 的那个文件夹）的绝对路径，例如
   * `D:\games\eratw`。不知道从哪找起时留空：读文件不受限，写盘与引擎工具会
   * 回落到当前会话工作区；填上后才会启用「工程根之外一律拒绝」的写盘边界。
   * 改完重启会话生效。
   */
  gameRoot: string
  /**
   * Writable-scope identity for this preset. The three modes mirror the
   * original era-harness partition; `self` keeps existing sessions safe.
   */
  identity: EraIdentityMode
  /**
   * Explicit persona roots, absolute or relative to `gameRoot`. Empty means
   * "classify by the conventional 口上 / KOJO names".
   */
  personaRoots: string[]
  /**
   * 写盘前是否弹审批卡片。本体侧 / 口上侧默认开启（每次真写都问你）；权限全开
   * 模式默认关闭（不逐条确认，但仍会备份）。不知道选哪个就保持默认。
   */
  requireWriteApproval: boolean
  /** Hard cap on bytes returned by one read. */
  maxBytes: number
  /**
   * Optional directory for compile baselines. Empty means
   * `%USERPROFILE%\.dsh-era-harness\baselines`.
   */
  baselineDir?: string
  /**
   * Byte cap for one log diagnosis. Logs are an order of magnitude larger than
   * source files (the measured `Analysis.log` is 449 KB, logs of long sessions
   * reach several MB), and a truncated log silently loses diagnostics, so this
   * default is deliberately higher than `maxBytes`.
   */
  maxLogBytes: number
  /**
   * 全局记忆开关（默认开启）。开启时，`era_memory` 管理的内容会注入到 Era
   * 会话的系统提示里；设为 false 后既不注入，`era_memory` 也会拒绝修改。
   */
  globalMemory: boolean
}

export const Config: Schema<Config> = Schema.object({
  gameRoot: Schema.string().default(''),
  identity: Schema.union(['self', 'persona', 'unrestricted'] as const).default('self'),
  personaRoots: Schema.array(Schema.string()).default([]),
  requireWriteApproval: Schema.boolean().default(true),
  maxBytes: Schema.number().default(262144).min(1),
  maxLogBytes: Schema.number().default(4194304).min(1),
  baselineDir: Schema.string().default(''),
  globalMemory: Schema.boolean().default(true),
})
