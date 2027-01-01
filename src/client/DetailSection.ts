/**
 * `plugins.detail.section`: the "怎么用" block on this bundle's own detail
 * page. Global only because it filters `subject` down to `dsh-era-harness`.
 */

import * as React from 'react'
import { color, font, radius } from './styles.ts'
import { EraBrandMark } from './ui/EraBrandMark.ts'

const STEPS = [
  '启用本插件：插件页里确认 dsh-era-harness 已启用（本插件没有设置页）。',
  '新建会话：在模式下拉里选「Era 编辑模式 · 本体侧」或「· 口上侧」（新手不建议一上来选权限全开）。',
  '确认游戏目录：在插件配置填 gameRoot，或把会话工作区选成 eraTW 工程根目录。',
  '开口说目标：把「目标 + 文件/目录 + 约束 + 期望结果」讲清楚，例如「先只读，不改文件，带我认识这个工程」。',
]

export function DetailSection(props: Record<string, unknown>): React.ReactElement | null {
  const subject = props.subject as { kind?: unknown; pkg?: { name?: unknown } } | undefined
  if (subject?.kind !== 'bundle' || subject?.pkg?.name !== 'dsh-era-harness') return null
  return React.createElement('div', {
    'data-era-detail-section': 'true',
    'data-era-skin': 'host',
    className: 'era-ui',
    style: {
      position: 'relative',
      overflow: 'hidden',
      border: `1px solid ${color.border1}`,
      borderRadius: radius.xl,
      background: `linear-gradient(135deg, ${color.accentSoft}, ${color.bgLayer1} 55%)`,
      color: color.textPrimary,
      fontFamily: font.family,
      fontSize: 13,
      lineHeight: 1.65,
      padding: '14px 16px',
      marginTop: 8,
    },
  },
    React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 } },
      React.createElement(EraBrandMark),
      React.createElement('div', null,
        React.createElement('div', { style: { fontWeight: 700, fontSize: 14 } }, '怎么用（五分钟上手）'),
        React.createElement('div', { style: { fontSize: 11, color: color.textTertiary } }, '启用后去任意 Era 会话打开右栏「Era 工作台」'),
      ),
    ),
    React.createElement('ol', { style: { margin: '0 0 10px', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 5 } },
      ...STEPS.map((step, index) => React.createElement('li', { key: `step-${index}` }, step)),
    ),
    React.createElement('div', { style: { color: color.textSecondary, fontSize: 12, paddingTop: 9, borderTop: `1px solid ${color.border1}` } },
      '完整内容在任意 Era 会话输入区左侧的「Era 工作台」按钮（右栏打开：上手指南 / 专属知识库 / 全局记忆 / 游戏更新），或输入 /era-help 看速查卡。',
    ),
  )
}