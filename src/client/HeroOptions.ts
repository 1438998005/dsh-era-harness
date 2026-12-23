/**
 * `conversation.hero.options`: blank-session starters for Era sessions.
 * 「看引导」 opens the right-sidebar guide; example chips prefill the draft only.
 */

import * as React from 'react'
import { useState } from 'react'
import { GUIDE_EXAMPLES } from '../guide/data/index.ts'
import { openGuideTab } from './dsh.ts'
import { useIsEra } from './gate.ts'
import { badgeStyle, color, ghostButtonStyle, radius } from './styles.ts'
import { describePrefill, prefillFromProps, useDraftState } from './ui/useDraft.ts'

const HERO_EXAMPLE_IDS = ['read-structure', 'make-kojo', 'diagnose-log'] as const

function HeroOptionsInner(props: Record<string, unknown>): React.ReactElement {
  const draftState = useDraftState(props)
  const [notice, setNotice] = useState('')
  const examples = HERO_EXAMPLE_IDS
    .map(id => GUIDE_EXAMPLES.find(example => example.id === id))
    .filter((example): example is (typeof GUIDE_EXAMPLES)[number] => example !== undefined)

  const fill = (text: string): void => {
    const ok = prefillFromProps(props, draftState, text)
    setNotice(describePrefill(draftState, ok))
  }

  return React.createElement('div', {
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 6,
      maxWidth: '100%',
    },
  },
    React.createElement('button', {
      type: 'button',
      'data-era-action': 'hero-open-guide',
      onClick: () => { openGuideTab() },
      style: { ...ghostButtonStyle, height: 24, fontSize: 12, color: color.brand, padding: '0 6px' },
    }, '看引导'),
    ...examples.map(example => React.createElement('button', {
      key: example.id,
      type: 'button',
      'data-era-action': `hero-example-${example.id}`,
      title: example.text,
      onClick: () => { fill(example.text) },
      style: {
        ...badgeStyle,
        height: 24,
        padding: '0 8px',
        border: `1px solid ${color.border1}`,
        background: color.bgBase,
        color: color.textSecondary,
        cursor: 'pointer',
        borderRadius: radius.lg,
      },
    }, `示例·${example.title}`)),
    notice !== ''
      ? React.createElement('span', { style: { fontSize: 11, color: color.textTertiary, width: '100%', textAlign: 'right' } }, notice)
      : null,
  )
}

export function HeroOptions(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(HeroOptionsInner, props)
}