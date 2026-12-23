/** `conversation.input.left`: the small 「指南」 button, visible in Era sessions only. */

import * as React from 'react'
import { openGuideTab } from './dsh.ts'
import { useIsEra } from './gate.ts'
import { ghostButtonStyle, color } from './styles.ts'

function GuideButtonInner(): React.ReactElement {
  return React.createElement('button', {
    type: 'button',
    'data-era-action': 'open-guide',
    'aria-label': '打开 Era 指南',
    title: '打开 Era 指南（右栏）',
    onClick: () => { openGuideTab() },
    style: {
      ...ghostButtonStyle,
      height: 26,
      padding: '0 7px',
      gap: 4,
      fontSize: 12,
      color: color.textSecondary,
    },
  }, '📖 指南')
}

export function GuideButton(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(GuideButtonInner)
}