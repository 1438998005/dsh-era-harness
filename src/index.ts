/**
 * Bundle entry: the era preset's tool plugin.
 *
 * Function form with named exports, per the dsh plugin contract. The preset row
 * in `cordis.patch.yml` mounts this module inside the `era` agent preset, so
 * these tools exist only for sessions running that mode.
 *
 * @module dsh-era-harness
 */

import type { Context } from '@deepseek-ai/cordis'
import { Config } from './config.ts'
import type { Config as EraConfig } from './config.ts'
import { registerPolicy } from './policy.ts'
import { registerEditTools } from './tools/edit.ts'
import { registerGameTools } from './tools/game.ts'
import { registerIdentityTools } from './tools/identity.ts'
import { registerKnowledgeTools } from './tools/knowledge.ts'
import { registerLogTools } from './tools/log.ts'
import { registerProfileTools } from './tools/profile.ts'
import { registerReferenceTools } from './tools/reference.ts'
import { registerSelfTestTools } from './tools/selftest.ts'
import { registerSymbolTools } from './tools/symbols.ts'
import { registerUndoTools } from './tools/undo.ts'
import { registerTools } from './tools.ts'

export const name = 'dsh-era-harness'
export const inject = ['tools', 'jobs']

export { Config }

/**
 * Mount the era tools and their write-scope guard.
 * @param ctx - plugin context.
 * @param config - resolved plugin configuration.
 */
export function apply(ctx: Context, config: EraConfig): void {
  registerTools(ctx, config)
  registerEditTools(ctx, config)
  registerGameTools(ctx, config)
  registerSelfTestTools(ctx, config)
  registerIdentityTools(ctx, config)
  registerLogTools(ctx, config)
  registerProfileTools(ctx, config)
  registerReferenceTools(ctx, config)
  registerSymbolTools(ctx, config)
  registerKnowledgeTools(ctx, config)
  registerUndoTools(ctx, config)
  registerPolicy(ctx, config)
}
