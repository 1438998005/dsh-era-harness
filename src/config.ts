/**
 * Plugin configuration for the era preset's tools.
 * @module dsh-era-harness/config
 */

import Schema from '@deepseek-ai/schemastery'
import type { EraIdentityMode } from './domain/identity.ts'

/** Runtime configuration resolved by the Loader from the preset row. */
export interface Config {
  /**
   * Absolute root of the target eraTW project. Empty means "not configured":
   * reads stay unrestricted, so set it to enable the write-scope guard.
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
   * Ask the user before a real (non-dryRun) `era_edit_erb` write. The
   * unrestricted preset turns this off; the other two keep it on.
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
}

export const Config: Schema<Config> = Schema.object({
  gameRoot: Schema.string().default(''),
  identity: Schema.union(['self', 'persona', 'unrestricted'] as const).default('self'),
  personaRoots: Schema.array(Schema.string()).default([]),
  requireWriteApproval: Schema.boolean().default(true),
  maxBytes: Schema.number().default(262144).min(1),
  maxLogBytes: Schema.number().default(4194304).min(1),
  baselineDir: Schema.string().default(''),
})
