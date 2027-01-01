/**
 * localStorage ledger for the onboarding dialog (one machine, one auto-show).
 * All access is try/catch-guarded and falls back to an in-memory copy when the
 * browser blocks storage; non-Era sessions never call these functions.
 */

export const GUIDE_STORAGE_KEY = 'dsh-era-harness.guide.v1'

export interface GuideLedger {
  version: 1
  onboardingDoneAt?: number
  dismissedAt?: number
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

let memoryLedger: GuideLedger | undefined
let forcedOpen = false
const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch {
      // A broken subscriber must not block the others.
    }
  }
}

/** Subscribe to manual reopen / settled changes (used by the onboarding host). */
export function subscribeOnboarding(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Safe access to the browser localStorage (undefined when blocked or absent). */
export function defaultStorage(): StorageLike | undefined {
  try {
    const candidate = (globalThis as { localStorage?: StorageLike }).localStorage
    if (candidate !== undefined && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
      return candidate
    }
  } catch {
    // Accessing localStorage itself can throw in locked-down contexts.
  }
  return undefined
}

function normalize(value: unknown): GuideLedger {
  if (value === null || typeof value !== 'object') return { version: 1 }
  const raw = value as Record<string, unknown>
  const ledger: GuideLedger = { version: 1 }
  if (typeof raw.onboardingDoneAt === 'number' && Number.isFinite(raw.onboardingDoneAt)) ledger.onboardingDoneAt = raw.onboardingDoneAt
  if (typeof raw.dismissedAt === 'number' && Number.isFinite(raw.dismissedAt)) ledger.dismissedAt = raw.dismissedAt
  return ledger
}

export function readLedger(storage: StorageLike | undefined = defaultStorage()): GuideLedger {
  if (storage === undefined) return memoryLedger !== undefined ? { ...memoryLedger } : { version: 1 }
  try {
    const text = storage.getItem(GUIDE_STORAGE_KEY)
    if (text === null || text === '') return { version: 1 }
    return normalize(JSON.parse(text))
  } catch {
    return memoryLedger !== undefined ? { ...memoryLedger } : { version: 1 }
  }
}

function persist(ledger: GuideLedger, storage: StorageLike | undefined): void {
  memoryLedger = { ...ledger }
  if (storage === undefined) return
  try {
    storage.setItem(GUIDE_STORAGE_KEY, JSON.stringify(ledger))
  } catch {
    // Quota or privacy mode: the in-memory copy still prevents repeat popups this page life.
  }
}

/** Has the user finished or dismissed the onboarding once on this machine? */
export function isOnboardingSettled(storage?: StorageLike): boolean {
  if (forcedOpen) return false
  const ledger = readLedger(storage)
  return ledger.onboardingDoneAt !== undefined || ledger.dismissedAt !== undefined
}

/** Mark the onboarding as done (start button / picked an example). */
export function markOnboardingDone(now: number = Date.now(), storage: StorageLike | undefined = defaultStorage()): GuideLedger {
  forcedOpen = false
  const ledger = readLedger(storage)
  ledger.onboardingDoneAt = now
  persist(ledger, storage)
  notify()
  return ledger
}

/** Mark the onboarding as dismissed (× / "later"); it auto-shows no more. */
export function markOnboardingDismissed(now: number = Date.now(), storage: StorageLike | undefined = defaultStorage()): GuideLedger {
  forcedOpen = false
  const ledger = readLedger(storage)
  ledger.dismissedAt = now
  persist(ledger, storage)
  notify()
  return ledger
}

/** Force the dialog open without rewriting the ledger ("reopen onboarding"). */
export function reopenOnboarding(): void {
  forcedOpen = true
  notify()
}

/** True while a manual "reopen" is pending. */
export function isForcedOpen(): boolean {
  return forcedOpen
}

/** Clear the forced flag after the dialog closes. */
export function clearForcedOpen(): void {
  forcedOpen = false
}

/** Test hook: forget the in-memory fallback and forced flag. */
export function resetGuideStorageStateForTests(): void {
  memoryLedger = undefined
  forcedOpen = false
  listeners.clear()
}