/**
 * React bridge between a slot's standard `useInput` / `inputActions` props and
 * the pure prefill helpers. Reading the draft subscribes to the host input
 * store; applying text never calls `submit()`.
 */

import { applyDraft, type DraftStateLike, type InputActionsLike } from '../prefill.ts'

export interface DraftHookState extends DraftStateLike {
  inputAvailable: boolean
}

export function useDraftState(props: Record<string, unknown>): DraftHookState {
  const useInput = props.useInput
  if (typeof useInput !== 'function') return { draft: '', hasChips: false, inputAvailable: false }
  const selectorHook = useInput as (selector: (state: unknown) => unknown) => unknown
  const draft = selectorHook(state => {
    const value = (state as { draft?: unknown } | undefined)?.draft
    return typeof value === 'string' ? value : ''
  })
  const occurrences = selectorHook(state => (state as { occurrences?: unknown } | undefined)?.occurrences)
  return {
    draft: typeof draft === 'string' ? draft : '',
    hasChips: Array.isArray(occurrences) && occurrences.length > 0,
    inputAvailable: true,
  }
}

export function prefillFromProps(
  props: Record<string, unknown>,
  draftState: DraftHookState,
  text: string,
): boolean {
  const actions = props.inputActions as InputActionsLike | undefined
  if (actions === undefined || typeof actions !== 'object') return false
  return applyDraft(actions, draftState, text)
}

/** Copy text into a block when the session composer is unavailable (no session context). */
export function describePrefill(state: DraftHookState, ok: boolean): string {
  if (!state.inputAvailable) return '当前没有可用的会话输入区：请先在 Era 会话里打开本页。'
  return ok ? '已填入输入框（没有发送，检查后再自己按发送）。' : '没能写入输入框；可以点「复制提示词」再粘贴。'
}