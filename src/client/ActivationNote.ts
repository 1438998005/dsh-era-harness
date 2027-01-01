/**
 * `plugins.bundle.activation`: one small banner after this bundle is enabled.
 * The host only mounts it for the activation flow; we still verify the key and
 * stay quiet for any other package.
 */

import * as React from 'react'
import { ERA_BUNDLE_ID } from './dsh.ts'
import { badgeStyle, buttonBaseStyle, color, radius } from './styles.ts'

export function ActivationNote(props: Record<string, unknown>): React.ReactElement | null {
  const packageName = props.packageName
  if (packageName !== ERA_BUNDLE_ID) return null
  const onDismiss = props.onDismiss as (() => void) | undefined
  const onOpenDetails = props.onOpenDetails as (() => void) | undefined
  return React.createElement('div', {
    'data-era-activation-note': 'true',
    'data-era-skin': 'host',
    className: 'era-ui',
    style: {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
      padding: '8px 12px',
      borderRadius: radius.lg,
      border: `1px solid ${color.border1}`,
      background: `linear-gradient(135deg, ${color.accentSoft}, ${color.bgLayer1} 60%)`,
      color: color.textPrimary,
      fontSize: 13,
      lineHeight: 1.5,
    },
  },
    React.createElement('span', { style: { ...badgeStyle, background: color.brand, color: color.brandText, fontWeight: 600 } }, '已启用'),
    React.createElement('span', { style: { flex: '1 1 220px' } },
      '下一步：新建会话 → 在模式下拉选「Era 编辑模式」（本体侧或口上侧）→ 确认游戏目录 → 开口。首次选中 Era 模式会弹出五步引导。',
    ),
    typeof onOpenDetails === 'function'
      ? React.createElement('button', {
        type: 'button',
        onClick: () => { onOpenDetails() },
        style: { ...buttonBaseStyle, height: 24, fontSize: 12 },
      }, '查看详情')
      : null,
    typeof onDismiss === 'function'
      ? React.createElement('button', {
        type: 'button',
        'aria-label': '关闭启用提示',
        onClick: () => { onDismiss() },
        style: { ...buttonBaseStyle, height: 24, fontSize: 12, width: 24, padding: 0 },
      }, '×')
      : null,
  )
}