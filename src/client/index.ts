/**
 * Client entry: mounts the gated Era guide UI. Every session-scoped component
 * checks the preset itself and returns null outside the three Era modes; the
 * only global slots are scoped to this bundle's own plugin page.
 */

import { ActivationNote } from './ActivationNote.ts'
import {
  ACTIVATION_KEY,
  DETAIL_SECTION_ID,
  openGuideTab,
  registerGlobalSlot,
  registerGuideTab,
  registerSessionSlot,
  setClientContext,
  type ClientContextLike,
} from './dsh.ts'
import { DetailSection } from './DetailSection.ts'
import { GuideButton } from './GuideButton.ts'
import { GuideHint } from './GuideHint.ts'
import { GuidePage } from './GuidePage.ts'
import { HeroOptions } from './HeroOptions.ts'
import { OnboardingHost } from './OnboardingHost.ts'
import { ensureEraStyles } from './styles.ts'

export const name = 'dsh-era-harness-client'
export const inject = ['slots', 'sidebarRight', 'sidebarRightTabs']

export function apply(ctx: ClientContextLike): void {
  ensureEraStyles()
  setClientContext(ctx)

  // Right-sidebar "Era 工作台" tab (opened only from Era-gated buttons).
  registerGuideTab(ctx, () => 'Era 工作台', GuidePage)

  // Session-scoped entry points (each component gates itself on the preset).
  registerSessionSlot(ctx, { name: 'conversation.input.left', id: 'era-guide-button', order: 40 }, GuideButton)
  registerSessionSlot(ctx, { name: 'conversation.hero.options', id: 'era-hero-options', order: 60 }, HeroOptions)
  registerSessionSlot(ctx, { name: 'conversation.input.overlay', id: 'era-guide-hint', order: 30 }, GuideHint)
  registerSessionSlot(ctx, { name: 'conversation.input.overlay', id: 'era-onboarding-host', order: 70 }, OnboardingHost)

  // The only two global slots: both filter to this package's own plugin page.
  registerGlobalSlot(ctx, { name: 'plugins.detail.section', id: DETAIL_SECTION_ID, order: 50 }, DetailSection)
  registerGlobalSlot(ctx, { name: 'plugins.bundle.activation', key: ACTIVATION_KEY }, ActivationNote)

  void openGuideTab
}