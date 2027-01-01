/**
 * `conversation.input.overlay`: hosts the onboarding dialog for Era sessions.
 * Auto-opens once per machine (ledger in storage) when an Era mode is active;
 * "重新打开新手引导" anywhere forces it without rewriting the ledger.
 */

import * as React from 'react'
import { useEffect, useRef, useState } from 'react'
import { isEraPreset, readSessionPreset, type EraPresetId } from './gate.ts'
import { OnboardingDialog, type OnboardingMode } from './OnboardingDialog.ts'
import { claimOnboardingAutoOpen, setOnboardingVisible } from './onboardingState.ts'
import { copyText } from './prefill.ts'
import {
  clearForcedOpen,
  isForcedOpen,
  isOnboardingSettled,
  markOnboardingDismissed,
  markOnboardingDone,
  subscribeOnboarding,
} from './storage.ts'
import { prefillFromProps, useDraftState } from './ui/useDraft.ts'
import { useEraSkinSurface } from './ui/useEraSkin.ts'

function OnboardingHostInner(props: Record<string, unknown> & { __eraPreset?: EraPresetId }): React.ReactElement {
  const draftState = useDraftState(props)
  useEraSkinSurface()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<OnboardingMode>('auto')
  const openRef = useRef(false)
  const modeRef = useRef<OnboardingMode>('auto')

  useEffect(() => {
    const show = (nextMode: OnboardingMode): void => {
      if (openRef.current) return
      openRef.current = true
      modeRef.current = nextMode
      setMode(nextMode)
      setOpen(true)
    }
    const evaluate = (): void => {
      if (openRef.current) return
      if (isForcedOpen()) {
        claimOnboardingAutoOpen()
        show('forced')
        return
      }
      if (isOnboardingSettled()) return
      if (claimOnboardingAutoOpen()) show('auto')
    }
    evaluate()
    return subscribeOnboarding(evaluate)
  }, [])

  useEffect(() => {
    setOnboardingVisible(open)
    return () => { if (open) setOnboardingVisible(false) }
  }, [open])

  const hide = (): void => {
    openRef.current = false
    setOpen(false)
  }

  const close = (reason: 'dismiss' | 'done'): void => {
    const wasForced = modeRef.current === 'forced'
    hide()
    if (wasForced) {
      clearForcedOpen()
      return
    }
    if (reason === 'dismiss') markOnboardingDismissed()
    else markOnboardingDone()
  }

  const pickExample = (text: string): void => {
    const ok = prefillFromProps(props, draftState, text)
    if (!ok) void copyText(text)
    close('done')
  }

  return React.createElement(OnboardingDialog, {
    open,
    presetId: props.__eraPreset,
    mode,
    onDismiss: () => { close('dismiss') },
    onDone: () => { close('done') },
    onPickExample: pickExample,
  })
}

function OnboardingHostGate(props: Record<string, unknown>): React.ReactElement | null {
  const preset = readSessionPreset(props)
  if (!isEraPreset(preset)) return null
  return React.createElement(OnboardingHostInner, { ...props, __eraPreset: preset })
}

export function OnboardingHost(props: Record<string, unknown>): React.ReactElement | null {
  return React.createElement(OnboardingHostGate, props)
}