/**
 * Tiny module-level coordination for the onboarding dialog and the per-session
 * hint: one auto-open claim per page life, and a visibility flag so the hint
 * stays quiet while the dialog is up.
 */

let modalVisible = false
let autoClaimed = false
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      // ignore subscriber failures
    }
  }
}

export function isOnboardingVisible(): boolean {
  return modalVisible
}

export function setOnboardingVisible(visible: boolean): void {
  if (modalVisible === visible) return
  modalVisible = visible
  notify()
}

export function subscribeOnboardingVisible(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** First caller in this page life gets true; used so multiple hosts never both auto-open. */
export function claimOnboardingAutoOpen(): boolean {
  if (autoClaimed) return false
  autoClaimed = true
  return true
}

export function resetOnboardingHostStateForTests(): void {
  modalVisible = false
  autoClaimed = false
  listeners.clear()
}