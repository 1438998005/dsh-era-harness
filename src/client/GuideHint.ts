/**
 * `conversation.input.overlay`: a short-lived per-conversation hint offering to
 * reopen onboarding. Auto-hides after 8 seconds; resets when the session
 * changes; stays hidden while the onboarding dialog itself is visible.
 */

import * as React from 'react'
import { useEffect, useState } from 'react'
import { useIsEra } from './gate.ts'
import { isOnboardingVisible, subscribeOnboardingVisible } from './onboardingState.ts'
import { reopenOnboarding } from './storage.ts'
import { badgeStyle, color, radius } from './styles.ts'
import { useEraSkinSurface } from './ui/useEraSkin.ts'

const HINT_MS = 8000

function GuideHintInner(props: Record<string, unknown>): React.ReactElement | null {
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
  useEraSkinSurface()
  const [visible, setVisible] = useState(true)
  const [modalVisible, setModalVisible] = useState(isOnboardingVisible())

  useEffect(() => {
    setVisible(true)
    const timer = setTimeout(() => { setVisible(false) }, HINT_MS)
    return () => { clearTimeout(timer) }
  }, [sessionId])

  useEffect(() => {
    setModalVisible(isOnboardingVisible())
    return subscribeOnboardingVisible(() => { setModalVisible(isOnboardingVisible()) })
  }, [])

  if (!visible || modalVisible) return null
  return React.createElement('div', {
    'data-era-guide-hint': 'true',
    role: 'status',
    className: 'era-ui',
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      maxWidth: '100%',
      padding: '3px 8px',
      borderRadius: radius.lg,
      border: `1px solid ${color.border1}`,
      background: color.bgLayer1,
      color: color.textSecondary,
      fontSize: 11,
      lineHeight: 1.4,
    },
  },
    React.createElement('span', { style: { ...badgeStyle, height: 17, fontSize: 10, background: color.accentSoft, color: color.accentInk, fontWeight: 600 } }, '新手引导'),
    React.createElement('button', {
      type: 'button',
      'data-era-action': 'reopen-onboarding-hint',
      onClick: () => {
        setVisible(false)
        reopenOnboarding()
      },
      style: {
        border: 'none',
        background: 'transparent',
        padding: 0,
        color: color.accentInk,
        fontSize: 11,
        cursor: 'pointer',
        textDecoration: 'underline',
        textUnderlineOffset: 2,
      },
    }, '重新打开新手引导'),
    React.createElement('button', {
      type: 'button',
      'aria-label': '关闭本次新手引导提示',
      onClick: () => { setVisible(false) },
      style: {
        border: 'none',
        background: 'transparent',
        padding: '0 2px',
        color: color.textTertiary,
        fontSize: 12,
        lineHeight: 1,
        cursor: 'pointer',
      },
    }, '×'),
  )
}

export function GuideHint(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(GuideHintInner, props)
}