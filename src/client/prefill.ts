/**
 * Draft prefill helpers. They only ever fill/insert text into the composer —
 * never call `submit()`. With inline chips present we insert at the captured
 * insertion span so chips stay intact; otherwise we append with `setDraft`.
 */

export interface InputActionsLike {
  setDraft?: (text: string) => void
  captureInsertion?: () => unknown
  insertText?: (text: string, span: unknown) => boolean
  submit?: (...args: unknown[]) => unknown
  [key: string]: unknown
}

export interface DraftStateLike {
  draft: string
  hasChips: boolean
}

export function buildExplainPrompt(title: string): string {
  return `请用更白话、一步一步地解释「${title}」，可以结合我当前工程举例；先不要修改任何文件。`
}

export function appendDraftText(draft: string, text: string): string {
  if (draft === '') return text
  return draft.endsWith('\n') ? `${draft}\n${text}` : `${draft}\n\n${text}`
}

/**
 * Fill the composer draft with `text`.
 *
 * With inline chips present, `setDraft` would replace the whole draft and drop
 * the chip references, so only `insertText` at a captured span is acceptable.
 * Callers fall back to copying the prompt when this returns false.
 * @returns true when text was applied via setDraft/insertText.
 */
export function applyDraft(actions: InputActionsLike | undefined, state: DraftStateLike, text: string): boolean {
  if (actions === undefined || text === '') return false
  if (state.hasChips) {
    if (typeof actions.captureInsertion !== 'function' || typeof actions.insertText !== 'function') return false
    try {
      const span = actions.captureInsertion()
      if (span === undefined || span === null) return false
      return actions.insertText(text, span) === true
    } catch {
      return false
    }
  }
  if (typeof actions.setDraft === 'function') {
    try {
      actions.setDraft(appendDraftText(state.draft, text))
      return true
    } catch {
      return false
    }
  }
  return false
}

/** Copy text to the clipboard when available (no session context fallback). */
export async function copyText(text: string): Promise<boolean> {
  try {
    const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (value: string) => Promise<void> } } }).navigator
    if (nav?.clipboard !== undefined && typeof nav.clipboard.writeText === 'function') {
      await nav.clipboard.writeText(text)
      return true
    }
  } catch {
    // ignore
  }
  return false
}