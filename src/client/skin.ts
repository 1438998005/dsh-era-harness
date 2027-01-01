/**
 * Era UI skin runtime. A skin is a purely visual layer scoped to `.era-ui`:
 * it sets `data-era-skin` on <html> and <body> while an Era surface is
 * mounted and never touches the host's design tokens or theme state.
 * `host` (default) removes the attribute so `.era-ui` falls back to the host
 * light/dark theme; non-Era sessions never carry the attribute at all.
 */

import { defaultStorage, type StorageLike } from './storage.ts'

export const ERA_SKIN_IDS = ['host', 'reimu-night', 'reimu-day', 'marisa-night'] as const

export type EraSkinId = (typeof ERA_SKIN_IDS)[number]

export const DEFAULT_ERA_SKIN: EraSkinId = 'host'
export const ERA_SKIN_STORAGE_KEY = 'dsh-era-harness.skin.v1'
export const ERA_SKIN_ATTRIBUTE = 'data-era-skin'

export interface EraSkinInfo {
  id: EraSkinId
  label: string
  hint: string
  tone: 'auto' | 'dark' | 'light'
}

export const ERA_SKIN_INFO: Record<EraSkinId, EraSkinInfo> = {
  host: { id: 'host', label: '跟随宿主', hint: '浅色 / 深色自动适配', tone: 'auto' },
  'reimu-night': { id: 'reimu-night', label: '博丽 · 朱夜', hint: '暖墨梅黑 × 朱红', tone: 'dark' },
  'reimu-day': { id: 'reimu-day', label: '博丽 · 本殿白', hint: '神社白 × 朱红', tone: 'light' },
  'marisa-night': { id: 'marisa-night', label: '魔理沙 · 星夜', hint: '女巫帽黑 × 星金', tone: 'dark' },
}

/** Swatch preview colours (self-drawn, no image assets). */
export const ERA_SKIN_SWATCHES: Record<EraSkinId, { bg: string; accent: string }> = {
  host: { bg: 'linear-gradient(135deg, #f4f4f5 0 48%, #1b1b1d 52% 100%)', accent: '#4176e6' },
  'reimu-night': { bg: '#251820', accent: '#D12B3D' },
  'reimu-day': { bg: '#FFFFFF', accent: '#C22133' },
  'marisa-night': { bg: '#181B24', accent: '#F0C44D' },
}

export function isEraSkinId(value: unknown): value is EraSkinId {
  return typeof value === 'string' && (ERA_SKIN_IDS as readonly string[]).includes(value)
}

export function normalizeEraSkin(value: unknown): EraSkinId {
  return isEraSkinId(value) ? value : DEFAULT_ERA_SKIN
}

let memorySkin: EraSkinId | undefined
let activeSkin: EraSkinId = DEFAULT_ERA_SKIN
let mountedSurfaces = 0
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

/**
 * Read the persisted skin; missing or invalid values fall back to `host`.
 * An in-memory choice made during this page life wins over storage so a
 * failing write (quota / locked-down storage) never reverts the skin when
 * Era surfaces remount.
 */
export function readEraSkin(storage: StorageLike | undefined = defaultStorage()): EraSkinId {
  if (memorySkin !== undefined) return memorySkin
  if (storage !== undefined) {
    try {
      const raw = storage.getItem(ERA_SKIN_STORAGE_KEY)
      if (raw !== null && raw !== '') return normalizeEraSkin(raw)
    } catch {
      // Locked-down storage: fall back to the default below.
    }
  }
  return DEFAULT_ERA_SKIN
}

/** Mirror the skin onto <html> and <body>; `host` removes both attributes. */
export function applyEraSkin(skin: EraSkinId): void {
  const normalized = normalizeEraSkin(skin)
  activeSkin = normalized
  if (typeof document === 'undefined') return
  try {
    const root = document.documentElement
    const body = document.body
    if (normalized === DEFAULT_ERA_SKIN) {
      root?.removeAttribute(ERA_SKIN_ATTRIBUTE)
      body?.removeAttribute(ERA_SKIN_ATTRIBUTE)
      return
    }
    root?.setAttribute(ERA_SKIN_ATTRIBUTE, normalized)
    body?.setAttribute(ERA_SKIN_ATTRIBUTE, normalized)
  } catch {
    // Best-effort: inline styles still resolve through the host fallbacks.
  }
}

/** The skin currently applied to the document. */
export function currentEraSkin(): EraSkinId {
  return activeSkin
}

/**
 * Persist an explicit choice and apply it. Choosing `host` removes the stored
 * key instead of writing the default (only explicit non-default choices are
 * persisted). Storage failures still apply the skin in memory.
 */
export function setEraSkin(skin: EraSkinId, storage: StorageLike | undefined = defaultStorage()): EraSkinId {
  const normalized = normalizeEraSkin(skin)
  memorySkin = normalized
  if (storage !== undefined) {
    try {
      if (normalized === DEFAULT_ERA_SKIN) {
        if (typeof storage.removeItem === 'function') storage.removeItem(ERA_SKIN_STORAGE_KEY)
        else storage.setItem(ERA_SKIN_STORAGE_KEY, '')
      } else {
        storage.setItem(ERA_SKIN_STORAGE_KEY, normalized)
      }
    } catch {
      // Quota / privacy mode: the in-memory value still applies for this page life.
    }
  }
  applyEraSkin(normalized)
  notify()
  return normalized
}

export function subscribeEraSkin(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * Mark one Era surface as mounted. The first mount applies the stored skin;
 * the last unmount clears `data-era-skin` so non-Era views stay untouched.
 */
export function acquireEraSkin(): () => void {
  mountedSurfaces += 1
  if (mountedSurfaces === 1) {
    applyEraSkin(readEraSkin())
    notify()
  }
  let released = false
  return () => {
    if (released) return
    released = true
    mountedSurfaces = Math.max(0, mountedSurfaces - 1)
    if (mountedSurfaces === 0) {
      applyEraSkin(DEFAULT_ERA_SKIN)
      notify()
    }
  }
}

/** Test hook: forget memory state, mount counter and listeners. */
export function resetEraSkinStateForTests(): void {
  memorySkin = undefined
  activeSkin = DEFAULT_ERA_SKIN
  mountedSurfaces = 0
  listeners.clear()
}
