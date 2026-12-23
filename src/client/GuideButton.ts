/** `conversation.input.left`: the 「Era 工作台」 button, visible in Era sessions only. */

import * as React from 'react'
import { openGuideTab } from './dsh.ts'
import { useIsEra } from './gate.ts'

function WorkspaceIcon(): React.ReactElement {
  return React.createElement('svg', {
    width: 13,
    height: 13,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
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

function GuideButtonInner(): React.ReactElement {
  return React.createElement('button', {
    type: 'button',
    className: 'era-ui era-btn',
    'data-variant': 'ghost',
    'data-era-action': 'open-guide',
    'aria-label': '打开 Era 工作台',
    title: '打开 Era 工作台（右栏）：上手指南 / 专属知识库 / 全局记忆 / 游戏更新',
    onClick: () => { openGuideTab() },
    style: {
      height: 26,
      padding: '0 8px',
      gap: 5,
      fontSize: 12,
    },
  }, React.createElement(WorkspaceIcon), 'Era 工作台')
}

export function GuideButton(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(GuideButtonInner)
}