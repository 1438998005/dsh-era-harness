/**
 * Era identity = the writable file scope, not a persona or a tone.
 *
 * The three modes mirror the original era-harness identity partition:
 * - `self`: system scripts and CSV inside the project, excluding persona files;
 * - `persona`: persona / KOJO files only;
 * - `unrestricted`: anything inside the project root.
 *
 * dsh has no per-message identity prefix, so the mode is selected by the agent
 * preset and this module only answers two questions: what does the mode mean,
 * and which side of the tree does a path belong to.
 *
 * @module dsh-era-harness/domain/identity
 */

import { isAbsolute, relative, resolve, sep } from 'node:path'
import { isInsideRoot } from './path.ts'

/** The three writable-scope modes. */
export type EraIdentityMode = 'self' | 'persona' | 'unrestricted'

/** Which side of the project a path belongs to. */
export type EraPathKind = 'self' | 'persona' | 'outside'

/** Human-readable definition of one mode. */
export interface EraIdentityDescriptor {
  /** Stable mode id. */
  id: EraIdentityMode
  /** Full label shown to the model and user. */
  label: string
  /** Short label for compact status output. */
  short: string
  /** One-line scope summary. */
  scope: string
  /** Prompt text injected by the preset. */
  directive: string
}

/** Directory names that conventionally mean "persona / KOJO" in eraTW trees. */
const PERSONA_DIR_RE = /口上|kojo|koujou/i

/** File names that conventionally mean "persona / KOJO" even outside a persona dir. */
const PERSONA_FILE_RE = /^(KOJO|EVENT_MESSAGE|CHARA_KOJO)/i

/** All modes, in the order the UI should present them. */
export const ERA_IDENTITY_MODES: readonly EraIdentityDescriptor[] = [
  {
    id: 'self',
    label: '本体侧',
    short: '本体',
    scope: '工程根内、口上目录以外的系统脚本与 CSV',
    directive:
      '当前身份：本体侧（只约束可写文件范围，不改变对话方式与任务风格）。\n'
      + '可直接修改：工程根内、口上目录以外的 ERB/ERH/CSV/配置文件。\n'
      + '口上目录属于另一侧：即使开了自动批准，跨过去写也会转人工确认；先说明原因与影响范围。\n'
      + '不确定某个文件属于哪一侧时，先调用 era_identity(path) 查询，不要凭目录名猜。',
  },
  {
    id: 'persona',
    label: '口上（剧本）侧',
    short: '口上',
    scope: '口上目录内的口上 / EVENT_MESSAGE / KOJO 相关文件',
    directive:
      '当前身份：口上（剧本）侧（只约束可写文件范围，不改变对话方式与任务风格）。\n'
      + '可直接修改：口上目录内的口上、EVENT_MESSAGE、KOJO 相关文件。\n'
      + '系统脚本、CSV、配置属于本体侧：跨过去写会转人工确认；先说明原因与影响范围。\n'
      + '不确定某个文件是否属于口上目录时，先调用 era_identity(path) 查询。',
  },
  {
    id: 'unrestricted',
    label: '权限全开',
    short: '全开',
    scope: '工程根内任意文件，不再逐条确认',
    directive:
      '当前身份：权限全开（只约束可写文件范围，不改变对话方式与任务风格）。\n'
      + '可修改工程根内任意文件，写盘不再逐条确认；仍要先备份、改完输出 diff 摘要。\n'
      + '工程根之外仍会被 ERA_OUT_OF_SCOPE 拒绝；需要跨出工程时先说明，不要尝试绕过。',
  },
] as const

/** Look up one mode definition, falling back to `self`. */
export function identityDescriptor(mode: EraIdentityMode): EraIdentityDescriptor {
  return ERA_IDENTITY_MODES.find(item => item.id === mode) ?? ERA_IDENTITY_MODES[0]!
}

/** Type guard for configuration and tool arguments. */
export function isEraIdentityMode(value: unknown): value is EraIdentityMode {
  return value === 'self' || value === 'persona' || value === 'unrestricted'
}

/** Prompt text for one mode. */
export function identityDirective(mode: EraIdentityMode): string {
  return identityDescriptor(mode).directive
}

/** Normalize a path for segment work. */
function normalizePath(value: string): string {
  return value.replace(/\\/g, '/')
}

/**
 * Infer the project root from a conventional `.../ERB/...` path.
 *
 * This is the zero-config path: an `.erb` file in an eraTW tree sits under an
 * `ERB` directory, whose parent is the project root. It is synchronous and
 * works for both the real game and temporary fixtures; a configured
 * `gameRoot` always wins.
 *
 * @param targetPath - absolute file path.
 * @returns the inferred root, or null when no `ERB` segment exists.
 */
export function inferGameRootFromPath(targetPath: string): string | null {
  if (!isAbsolute(targetPath)) return null
  const parts = resolve(targetPath).split(/[\\/]/)
  for (let index = parts.length - 2; index > 0; index--) {
    if ((parts[index] ?? '').toLowerCase() === 'erb') {
      const root = parts.slice(0, index).join(sep)
      // A file directly under a drive root (`C:\ERB\A.ERB`) would otherwise
      // produce the drive-relative `C:`, which is not an absolute project root.
      return root.endsWith(':') ? `${root}${sep}` : (root === '' ? sep : root)
    }
  }
  return null
}

/**
 * Resolve the root used for identity and guard checks.
 * @param configuredRoot - `config.gameRoot`; empty means auto-detect.
 * @param targetPath - path being checked.
 * @returns an absolute root, or empty when it cannot be inferred.
 */
export function effectiveGameRoot(configuredRoot: string, targetPath: string): string {
  if (configuredRoot !== '') return resolve(configuredRoot)
  return inferGameRootFromPath(targetPath) ?? ''
}

/** Where an engine launch root came from. */
export type GameRootSource = 'config' | 'workspace'

/** A resolved engine project root and its origin. */
export interface ResolvedGameRoot {
  /** Absolute project root. */
  root: string
  /** `config` when `gameRoot` was set; `workspace` when the session cwd stood in. */
  source: GameRootSource
}

/** Human-readable source label for approval and error text. */
export function gameRootSourceLabel(source: GameRootSource): string {
  return source === 'config' ? '配置' : '会话工作区'
}

/**
 * Resolve the project root for launching the engine.
 *
 * A configured `gameRoot` always wins. When it is empty, the session workspace
 * is the zero-config fallback: opening the game directory as the dsh workspace
 * makes the engine discoverable without editing a profile. A relative
 * workspace is ignored — resolving it against the host process cwd would
 * silently point the launch at an unrelated tree.
 *
 * @param configuredRoot - `config.gameRoot`; empty means "not configured".
 * @param workspace - session working directory from the tool execution context.
 * @returns the root and its source, or undefined when neither is usable.
 */
export function resolveGameRoot(
  configuredRoot: string,
  workspace?: string,
): ResolvedGameRoot | undefined {
  const configured = configuredRoot.trim()
  if (configured !== '') return { root: resolve(configured), source: 'config' }
  const fallback = workspace?.trim() ?? ''
  if (fallback !== '' && isAbsolute(fallback)) return { root: resolve(fallback), source: 'workspace' }
  return undefined
}

/**
 * Resolve one persona root entry.
 *
 * Relative entries are relative to the project root, so a config can say
 * `ERB/CustomScripts` without knowing where the workspace lives.
 */
function resolvePersonaRoot(gameRoot: string, entry: string): string {
  return isAbsolute(entry) ? resolve(entry) : resolve(gameRoot, entry)
}

/**
 * Decide which side of the project a path belongs to.
 *
 * The decision only looks at segments relative to `gameRoot`. Matching the
 * absolute path would break the moment the workspace folder itself is named
 * `口上工程` or `kojo-work`: every file in it would be classified as persona.
 *
 * Precedence: explicit `personaRoots` first, then persona directory segments,
 * then persona file-name conventions, then `self`. Anything outside the project
 * root is `outside` and is never writable through the identity policy.
 *
 * @param gameRoot - absolute project root; empty means "not configured".
 * @param targetPath - absolute path to classify.
 * @param personaRoots - optional explicit roots, absolute or relative to `gameRoot`.
 * @returns the path kind.
 */
export function classifyEraPath(
  gameRoot: string,
  targetPath: string,
  personaRoots: readonly string[] = [],
): EraPathKind {
  if (gameRoot === '' || !isAbsolute(gameRoot) || !isAbsolute(targetPath)) return 'outside'
  if (!isInsideRoot(gameRoot, targetPath)) return 'outside'

  const absoluteTarget = resolve(targetPath)
  for (const entry of personaRoots) {
    if (entry.trim() === '') continue
    if (isInsideRoot(resolvePersonaRoot(gameRoot, entry), absoluteTarget)) return 'persona'
  }

  const rel = normalizePath(relative(resolve(gameRoot), absoluteTarget))
  const segments = rel.split('/').filter(segment => segment !== '' && segment !== '.')
  if (segments.length === 0) return 'self'

  const dirs = segments.slice(0, -1)
  if (dirs.some(segment => PERSONA_DIR_RE.test(segment))) return 'persona'

  const base = segments[segments.length - 1] ?? ''
  return PERSONA_FILE_RE.test(base) ? 'persona' : 'self'
}
