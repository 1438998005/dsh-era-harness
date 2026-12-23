/**
 * The single thin adapter between our Client UI and dsh 0.3's client services.
 * Everything else in `src/client` stays free of direct `ctx.*` assumptions so a
 * host upgrade only needs edits here.
 */

import type { ComponentType } from 'react'

export const ERA_BUNDLE_ID = 'dsh-era-harness'
export const GUIDE_TAB_ID = 'dsh-era-harness-guide'
export const GUIDE_TAB_KIND = 'era-guide'
export const DETAIL_SECTION_ID = 'era-harness-guide-detail'
export const ACTIVATION_KEY = ERA_BUNDLE_ID

export interface SlotOptions {
  name: string
  id?: string
  key?: string
  order?: number
}

export interface SlotsService {
  register: (options: SlotOptions, component: ComponentType<any>) => () => void
  inject: (slotName: string, register: () => unknown) => () => void
}

export interface SidebarRightTabsService {
  register: (definition: { id: string; kind: string; title: () => string; icon?: unknown }) => () => void
}

export interface SidebarRightService {
  openTab: (kind: string, options?: Record<string, unknown>) => unknown
}

export interface ClientContextLike {
  slots: SlotsService
  sidebarRight?: SidebarRightService
  sidebarRightTabs?: SidebarRightTabsService
  remote?: unknown
  uiWorkspace?: unknown
  [key: string]: unknown
}

/** Session-scoped slot names we are allowed to touch (purity whitelist). */
export const SESSION_SLOT_NAMES = [
  'conversation.hero.options',
  'conversation.input.left',
  'conversation.input.overlay',
  'conversation.input.dock',
  'sidebar.right.pane.tab',
] as const

/** The only non-session slots we register: both scoped to this package itself. */
export const GLOBAL_SLOT_NAMES = [
  'plugins.detail.section',
  'plugins.bundle.activation',
] as const

/** Forbidden slot names (documented here as a tripwire; tests scan for them). */
export const FORBIDDEN_SLOT_HINTS = {
  settingsSection: 'settings.' + 'section',
  settingsOnboarding: 'settings.' + 'onboarding',
  actionCards: 'action-' + 'cards',
} as const

let activeContext: ClientContextLike | undefined

export function setClientContext(ctx: ClientContextLike): void {
  activeContext = ctx
}

export function getClientContext(): ClientContextLike | undefined {
  return activeContext
}

/** Register a session-scoped slot lazily via `slots.inject`. */
export function registerSessionSlot(
  ctx: ClientContextLike,
  slot: { name: typeof SESSION_SLOT_NAMES[number]; id: string; order?: number },
  component: ComponentType<any>,
): void {
  const options: SlotOptions = { name: slot.name, id: slot.id, ...(slot.order !== undefined ? { order: slot.order } : {}) }
  ctx.slots.inject(slot.name, () => ctx.slots.register(options, component))
}

/** Register one of the two allowed global slots. */
export function registerGlobalSlot(
  ctx: ClientContextLike,
  slot: { name: typeof GLOBAL_SLOT_NAMES[number]; id?: string; key?: string; order?: number },
  component: ComponentType<any>,
): void {
  const options: SlotOptions = {
    name: slot.name,
    ...(slot.id !== undefined ? { id: slot.id } : {}),
    ...(slot.key !== undefined ? { key: slot.key } : {}),
    ...(slot.order !== undefined ? { order: slot.order } : {}),
  }
  ctx.slots.register(options, component)
}

/** Register the right-sidebar "Era 工作台" tab definition + its pane body slot. */
export function registerGuideTab(ctx: ClientContextLike, title: () => string, body: ComponentType<any>): void {
  ctx.sidebarRightTabs?.register({ id: GUIDE_TAB_ID, kind: GUIDE_TAB_KIND, title })
  ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
    { name: 'sidebar.right.pane.tab', key: GUIDE_TAB_ID },
    body,
  ))
}

/** Open the guide tab in the right sidebar. */
export function openGuideTab(ctx: ClientContextLike | undefined = activeContext): boolean {
  try {
    const result = ctx?.sidebarRight?.openTab(GUIDE_TAB_KIND)
    void result
    return ctx?.sidebarRight !== undefined
  } catch {
    return false
  }
}