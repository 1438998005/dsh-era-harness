/**
 * Pure gate helpers. Every session-scoped component asks these before it
 * renders anything or starts a timer: unknown/undefined presets count as
 * non-Era, so the standard modes stay completely clean.
 */

export const ERA_PRESET_IDS = ['era', 'era-persona', 'era-unrestricted'] as const

export type EraPresetId = (typeof ERA_PRESET_IDS)[number]

export function isEraPreset(id: unknown): id is EraPresetId {
  return typeof id === 'string' && (ERA_PRESET_IDS as readonly string[]).includes(id)
}

export interface SessionPresetLookup {
  sessionId?: unknown
  useSessions?: unknown
  useSession?: unknown
}

/**
 * Read `projectionValues.agentPreset` for the current session through the
 * host-provided `useSessions` hook. Returns `undefined` when the slot has no
 * session context, the hook is missing, or the value is not there yet.
 */
export function readSessionPreset(props: SessionPresetLookup): unknown {
  const sessionId = props.sessionId
  const useSessions = props.useSessions
  if (typeof sessionId !== 'string' || typeof useSessions !== 'function') return undefined
  try {
    return (useSessions as (selector: (state: unknown) => unknown) => unknown)(
      (state: unknown) => {
        const byId = (state as { byId?: Record<string, { projectionValues?: { agentPreset?: unknown } }> } | undefined)?.byId
        return byId?.[sessionId]?.projectionValues?.agentPreset
      },
    )
  } catch {
    return undefined
  }
}

/** Hook-shaped boolean for session-scoped slot components. */
export function useIsEra(props: SessionPresetLookup): boolean {
  return isEraPreset(readSessionPreset(props))
}

export type EraPresetLabel = '本体侧' | '口上侧' | '权限全开'

export interface EraPresetInfo {
  id: EraPresetId
  label: string
  identity: '本体侧' | '口上侧' | '权限全开'
  approval: '逐条确认' | '不逐条确认'
  short: string
}

export const ERA_PRESET_INFO: Record<EraPresetId, EraPresetInfo> = {
  era: {
    id: 'era',
    label: 'Era 编辑模式 · 本体侧',
    identity: '本体侧',
    approval: '逐条确认',
    short: '改工程本体；写盘前逐条弹审批，最稳妥。',
  },
  'era-persona': {
    id: 'era-persona',
    label: 'Era 编辑模式 · 口上侧',
    identity: '口上侧',
    approval: '逐条确认',
    short: '写口上 / 台词；写盘前逐条弹审批。',
  },
  'era-unrestricted': {
    id: 'era-unrestricted',
    label: 'Era 编辑模式 · 权限全开',
    identity: '权限全开',
    approval: '不逐条确认',
    short: '全部放开、不逐条确认；仍会备份，新手不建议一上来就用。',
  },
}

export function presetInfoOf(preset: unknown): EraPresetInfo | undefined {
  return isEraPreset(preset) ? ERA_PRESET_INFO[preset] : undefined
}