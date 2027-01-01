/** `conversation.input.left`: the 「Era 工作台」 button, visible in Era sessions only. */

import * as React from 'react'
import { openGuideTab } from './dsh.ts'
import { useIsEra } from './gate.ts'
import { WorkspaceGlyph } from './ui/icons.ts'
import { useEraSkinSurface } from './ui/useEraSkin.ts'

function GuideButtonInner(): React.ReactElement {
  useEraSkinSurface()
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
  }, React.createElement(WorkspaceGlyph, { size: 13 }), 'Era 工作台')
}

export function GuideButton(props: Record<string, unknown>): React.ReactElement | null {
  if (!useIsEra(props)) return null
  return React.createElement(GuideButtonInner)
}