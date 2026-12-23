/**
 * `conversation.hero.options`: compact starters for blank Era sessions.
 * 「Era 工作台」 opens the right-sidebar workspace; example chips prefill the draft only.
 */

import * as React from 'react'
import { useState } from 'react'
import { GUIDE_EXAMPLES } from '../guide/data/index.ts'
import { openGuideTab } from './dsh.ts'
import { useIsEra } from './gate.ts'
import { color } from './styles.ts'
import { describePrefill, prefillFromProps, useDraftState } from './ui/useDraft.ts'

const HERO_EXAMPLE_IDS = ['read-structure', 'make-kojo', 'diagnose-log'] as const
const HERO_EXAMPLE_SHORT: Record<(typeof HERO_EXAMPLE_IDS)[number], string> = {
  'read-structure': '读工程',
  'make-kojo': '写口上',
  'diagnose-log': '看日志',
}

function WorkspaceGlyph(): React.ReactElement {
  return React.createElement('svg', {
    width: 12,
    height: 12,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    style: { display: 'block', flex: 'none' },
  },
    React.createElement('path', { d: 'M4 4h7v7H4z' }),
    React.createElement('path', { d: 'M13 4h7v7h-7z' }),
    React.createElement('path', { d: 'M4 13h7v7H4z' }),
    React.createElement('path', { d: 'M13 13h7v7h-7z' }),
  )
}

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
    className: 'era-ui',
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 5,
      maxWidth: '100%',
      minWidth: 0,
    },
  },
    React.createElement('button', {
      type: 'button',
      className: 'era-pill',
      'data-tone': 'accent',
      'data-era-action': 'hero-open-guide',
      title: '打开右栏「Era 工作台」：上手指南、专属知识库、全局记忆、游戏更新',
      onClick: () => { openGuideTab() },
      style: { height: 25, fontSize: 11.5 },
    }, React.createElement(WorkspaceGlyph), 'Era 工作台'),
    React.createElement('span', { className: 'era-hero-sep', 'aria-hidden': 'true' }),
    ...examples.map(example => React.createElement('button', {
      key: example.id,
      type: 'button',
      className: 'era-pill',
      'data-era-action': `hero-example-${example.id}`,
      title: `${example.title}：${example.text}`,
      onClick: () => { fill(example.text) },
      style: { height: 25, fontSize: 11.5 },
    }, HERO_EXAMPLE_SHORT[example.id as (typeof HERO_EXAMPLE_IDS)[number]] ?? example.title)),
    notice !== ''
      ? React.createElement('span', { style: { fontSize: 10.5, color: color.textTertiary, width: '100%', textAlign: 'right', lineHeight: 1.4 } }, notice)
      : null,
  )
}

export function HeroOptions(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(HeroOptionsInner, props)
}