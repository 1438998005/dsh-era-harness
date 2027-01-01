/**
 * Five-step "Era 第一次见面" modal. Portal to document.body, focus trap,
 * Escape to close, background inert. Rendered only from an Era-gated host.
 */

import * as React from 'react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { CSSProperties, ReactNode } from 'react'
import { GUIDE_EXAMPLES } from '../guide/data/index.ts'
import { ERA_PRESET_INFO, ERA_PRESET_IDS, type EraPresetId } from './gate.ts'
import { ERA_SKIN_IDS, ERA_SKIN_INFO } from './skin.ts'
import { badgeStyle, color, font, radius } from './styles.ts'
import { EraBrandMark } from './ui/EraBrandMark.ts'
import { EraBadge, EraButton } from './ui/primitives.ts'
import { useEraSkinControl } from './ui/useEraSkin.ts'

export type OnboardingMode = 'auto' | 'forced'

export interface OnboardingDialogProps {
  open: boolean
  presetId: EraPresetId | undefined
  mode: OnboardingMode
  onDismiss: () => void
  onDone: () => void
  onPickExample: (text: string) => void
}

const STEP_TITLES = ['认识', '三种模式', '游戏目录', '两条路线', '示例句'] as const

type RailChoice = 'kojo' | 'self' | undefined

const inlineCode: CSSProperties = {
  ...badgeStyle,
  height: 'auto',
  borderRadius: radius.sm,
  fontFamily: font.mono,
  padding: '2px 6px',
  color: color.textPrimary,
  background: color.bgLayer2,
}

function BadgePill(props: { children?: ReactNode; tone?: 'default' | 'accent' }): React.ReactElement {
  return React.createElement(EraBadge, {
    style: props.tone === 'accent'
      ? { background: color.accentSoft, color: color.accentInk, fontWeight: 600 }
      : { background: color.bgLayer2, color: color.textSecondary },
  }, props.children)
}

function stepContent(step: number, presetId: EraPresetId | undefined): ReactNode {
  if (step === 0) {
    return React.createElement('div', { className: 'era-onboarding-step', style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      React.createElement('div', {
        style: {
          padding: '12px 13px',
          borderRadius: radius.lg,
          border: `1px solid color-mix(in srgb, ${color.accent} 24%, ${color.border1})`,
          background: `linear-gradient(135deg, ${color.accentSoft}, transparent 70%)`,
          lineHeight: 1.7,
          fontSize: 12.5,
        },
      },
        'dsh 版 Era 编辑模式把 eraTW / Emuera 工程能力搬进了 dsh：在一个对话里读工程、查指令手册、写口上、改本体、诊断日志。它不是「全自动改游戏」，而是有边界的助手。',
      ),
      React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 } },
        React.createElement('div', { className: 'era-card', style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 } },
          React.createElement('div', { style: { fontSize: 12, fontWeight: 600, color: color.success } }, '能做'),
          React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.65, color: color.textSecondary } },
            '编码安全地读写 ERB、查 ERABASIC 手册、诊断 Emuera.log，以及更新 / 专属知识库 / 全局记忆。',
          ),
        ),
        React.createElement('div', { className: 'era-card', style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 } },
          React.createElement('div', { style: { fontSize: 12, fontWeight: 600, color: color.error } }, '不会做'),
          React.createElement('div', { style: { fontSize: 11.5, lineHeight: 1.65, color: color.textSecondary } },
            '不静默改文件；写盘前先备份并弹审批；权限全开也仍会先备份；不读密钥文件。',
          ),
        ),
      ),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 } },
        React.createElement(BadgePill, { tone: 'accent' }, '① 先读后写'),
        React.createElement(BadgePill, { tone: 'accent' }, '② 写前备份'),
        React.createElement(BadgePill, { tone: 'accent' }, '③ 写盘点审批'),
      ),
    )
  }
  if (step === 1) {
    return React.createElement('div', { className: 'era-onboarding-step', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      ...ERA_PRESET_IDS.map(id => {
        const info = ERA_PRESET_INFO[id]
        const current = id === presetId
        return React.createElement('div', {
          key: id,
          style: {
            border: `1px solid ${current ? color.accent : color.border1}`,
            borderRadius: radius.md,
            background: current ? color.accentSoft : color.bgLayer1,
            padding: '10px 12px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
          },
        },
          React.createElement('span', {
            'aria-hidden': 'true',
            style: {
              width: 16,
              height: 16,
              marginTop: 2,
              flex: 'none',
              borderRadius: 999,
              border: `1.5px solid ${current ? color.accent : color.border3}`,
              background: current ? color.accent : 'transparent',
              boxShadow: current ? `inset 0 0 0 3px ${color.bgBase}` : 'none',
              boxSizing: 'border-box',
            },
          }),
          React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: 1 } },
            React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              React.createElement('span', { style: { fontWeight: 600, fontSize: 13 } }, info.label),
              current ? React.createElement(BadgePill, { tone: 'accent' }, '你当前选的') : null,
            ),
            React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, lineHeight: 1.55 } }, info.short),
          ),
        )
      }),
      React.createElement('div', { style: { fontSize: 11.5, color: color.textTertiary, lineHeight: 1.6 } },
        '不知道选哪个：写口上 → 口上侧；改工程本体 → 本体侧；权限全开留给熟悉之后。随时可以在输入区上方的模式下拉切换。',
      ),
    )
  }
  if (step === 2) {
    return React.createElement('div', { className: 'era-onboarding-step', style: { display: 'flex', flexDirection: 'column', gap: 9 } },
      React.createElement('div', { style: { fontSize: 12.5, lineHeight: 1.7 } },
        '游戏目录（gameRoot）就是 eraTW 工程的根文件夹，也就是里面有 ',
        React.createElement('code', { style: inlineCode }, 'ERB/'),
        ' 的那个目录。',
      ),
      React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        ...[
          ['在插件配置里把 gameRoot 填成工程根目录的绝对路径。', '配置项'],
          ['留空也能用：写盘与引擎工具会回落到当前会话的工作区；读文件不受限。', '默认回落'],
          ['填上之后才启用「工程根之外一律拒绝」的写盘边界，更稳。', '写盘边界'],
        ].map(([text, tag]) => React.createElement('div', {
          key: text,
          className: 'era-card',
          style: { display: 'flex', alignItems: 'flex-start', gap: 8, padding: '7px 10px' },
        },
          React.createElement('span', { style: { flex: 'none', marginTop: 1 } }, React.createElement(BadgePill, null, tag)),
          React.createElement('span', { style: { fontSize: 12, lineHeight: 1.6, color: color.textSecondary } }, text),
        )),
      ),
      React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 11.5, color: color.textSecondary } },
        '不确定是否生效？直接问 AI：',
        React.createElement('code', { style: inlineCode }, '我的游戏目录当前生效是哪个？'),
      ),
    )
  }
  return null
}

export function OnboardingDialog(props: OnboardingDialogProps): React.ReactElement | null {
  const { open, presetId, mode, onDismiss, onDone, onPickExample } = props
  const [step, setStep] = useState(0)
  const [rail, setRail] = useState<RailChoice>(undefined)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss
  const { skin, pickSkin } = useEraSkinControl()

  useEffect(() => {
    if (!open) return
    setStep(0)
    setRail(undefined)
  }, [open])

  useEffect(() => {
    if (!open) return
    const dialog = dialogRef.current
    const backdrop = backdropRef.current
    const previousActive = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null
    try {
      dialog?.focus()
    } catch {
      // ignore focus failures
    }
    const body = document.body
    const previousOverflow = body.style.overflow
    body.style.overflow = 'hidden'
    const saved: Array<{ el: HTMLElement & { inert?: boolean }; inert: boolean | undefined; aria: string | null }> = []
    for (const child of Array.from(body.children)) {
      const el = child as HTMLElement & { inert?: boolean }
      if (el === backdrop || el.contains(backdrop) || backdrop?.contains(el) === true) continue
      saved.push({ el, inert: el.inert, aria: el.getAttribute('aria-hidden') })
      try {
        el.inert = true
        el.setAttribute('aria-hidden', 'true')
      } catch {
        // ignore
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onDismissRef.current()
        return
      }
      if (event.key !== 'Tab' || dialog === null) return
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter(el => el.offsetParent !== null || el === document.activeElement)
      if (focusable.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      const active = document.activeElement
      if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      for (const item of saved) {
        try {
          item.el.inert = item.inert ?? false
          if (item.aria === null) item.el.removeAttribute('aria-hidden')
          else item.el.setAttribute('aria-hidden', item.aria)
        } catch {
          // ignore
        }
      }
      body.style.overflow = previousOverflow
      try {
        previousActive?.focus?.()
      } catch {
        // ignore
      }
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null
  const total = STEP_TITLES.length
  const stepTitle = STEP_TITLES[Math.min(step, total - 1)] ?? ''

  const stepBody = ((): ReactNode => {
    if (step === 0) return stepContent(0, presetId)
    if (step === 1) return stepContent(1, presetId)
    if (step === 2) return stepContent(2, presetId)
    if (step === 3) {
      const rails: Array<{ id: 'kojo' | 'self'; title: string; subtitle: string; steps: string[]; first: string }> = [
        {
          id: 'kojo',
          title: '口上线：写口上',
          subtitle: '角色台词、事件文本、分歧与事件分支。',
          steps: ['先读 kojo-what-and-where', '看最小模板与输出指令', '写前先备份，写后跑验证'],
          first: '写口上',
        },
        {
          id: 'self',
          title: '本体线：改工程',
          subtitle: 'ERB 工程结构、ERABASIC 语法、系统脚本与重构。',
          steps: ['先读 project-structure', '理解主流程与命名约定', '最小改动 + 符号索引 + 回滚'],
          first: '改本体',
        },
      ]
      return React.createElement('div', { className: 'era-onboarding-step', style: { display: 'flex', flexDirection: 'column', gap: 9 } },
        React.createElement('div', { style: { fontSize: 12.5, lineHeight: 1.65, color: color.textSecondary } },
          '两条路线都完整支持，没有主次之分。选一个你更想先了解的（只影响下一步示例句的排序）：',
        ),
        React.createElement('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
          ...rails.map(railItem => {
            const selected = rail === railItem.id
            return React.createElement('button', {
              key: railItem.id,
              type: 'button',
              'aria-pressed': selected,
              className: 'era-onboarding-choice',
              onClick: () => { setRail(railItem.id) },
              style: {
                flex: '1 1 200px',
                textAlign: 'left',
                cursor: 'pointer',
                border: `1px solid ${selected ? color.accent : color.border1}`,
                borderRadius: radius.md,
                background: selected ? color.accentSoft : color.bgBase,
                color: color.textPrimary,
                fontFamily: font.family,
                padding: '11px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              },
            },
              React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                React.createElement('span', { style: { fontWeight: 600, fontSize: 13 } }, railItem.title),
                selected ? React.createElement(BadgePill, { tone: 'accent' }, '已选') : null,
              ),
              React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, lineHeight: 1.55 } }, railItem.subtitle),
              React.createElement('ol', { style: { margin: '2px 0 0', paddingLeft: 18, fontSize: 11.5, color: color.textSecondary, lineHeight: 1.65 } },
                ...railItem.steps.map(item => React.createElement('li', { key: item }, item)),
              ),
            )
          }),
        ),
      )
    }
    // step 4: examples ordered by the chosen rail
    const order = rail === 'kojo'
      ? ['make-kojo', 'read-structure', 'diagnose-log']
      : rail === 'self'
        ? ['edit-self', 'read-structure', 'diagnose-log']
        : ['read-structure', 'make-kojo', 'diagnose-log']
    const examples = order
      .map(id => GUIDE_EXAMPLES.find(example => example.id === id))
      .filter((example): example is (typeof GUIDE_EXAMPLES)[number] => example !== undefined)
    return React.createElement('div', { className: 'era-onboarding-step', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      React.createElement('div', { style: { fontSize: 12.5, lineHeight: 1.65, color: color.textSecondary } },
        '点任意一句示例，它只会填入输入框（不会自动发送）。检查后你自己按发送。',
      ),
      ...examples.map(example => React.createElement('button', {
        key: example.id,
        type: 'button',
        className: 'era-card era-card-interactive era-onboarding-choice',
        onClick: () => { onPickExample(example.text) },
        style: {
          textAlign: 'left',
          cursor: 'pointer',
          color: color.textPrimary,
          fontFamily: font.family,
          padding: '10px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
        },
      },
        React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 } },
          example.title,
          React.createElement('span', { style: { marginLeft: 'auto', fontSize: 10.5, color: color.accentInk, fontWeight: 500 } }, '填入输入框 →'),
        ),
        React.createElement('div', { style: { fontSize: 12, color: color.textSecondary, lineHeight: 1.55 } }, example.text),
        example.note !== undefined
          ? React.createElement('div', { style: { fontSize: 11, color: color.textTertiary } }, example.note)
          : null,
      )),
      React.createElement('div', { style: { fontSize: 11, color: color.textTertiary, lineHeight: 1.55 } },
        '之后也可以在输入区左侧点「Era 工作台」打开完整工作台，或在工作台顶部点「新手引导」重新打开本引导。',
      ),
    )
  })()

  const modal = React.createElement('div', {
    ref: backdropRef,
    'data-era-onboarding': 'true',
    role: 'presentation',
    // The backdrop is a direct child of <body>; it needs `.era-ui` so
    // `--era-mask` (and other skin tokens) resolve for the dimming layer.
    className: 'era-ui',
    onMouseDown: (event: React.MouseEvent<HTMLDivElement>) => {
      if (event.target === event.currentTarget) onDismiss()
    },
    style: {
      position: 'fixed',
      inset: 0,
      zIndex: 9999,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 16,
      background: color.mask,
      backdropFilter: 'blur(6px)',
      WebkitBackdropFilter: 'blur(6px)',
      boxSizing: 'border-box',
    },
  },
    React.createElement('div', {
      ref: dialogRef,
      role: 'dialog',
      'aria-modal': true,
      'aria-label': 'Era 第一次见面 · 新手引导',
      tabIndex: -1,
      className: 'era-ui era-onboarding-dialog',
      style: {
        width: 'min(600px, calc(100vw - 32px))',
        maxHeight: 'calc(100vh - 40px)',
        display: 'flex',
        flexDirection: 'column',
        background: color.bgBase,
        color: color.textPrimary,
        border: `1px solid ${color.border2}`,
        borderRadius: radius.xl,
        boxShadow: 'var(--era-shadow-dialog)',
        fontFamily: font.family,
        fontSize: 13,
        outline: 'none',
        overflow: 'hidden',
      },
    },
      // Header
      React.createElement('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '14px 16px 12px',
          borderBottom: `1px solid ${color.border1}`,
          background: `linear-gradient(180deg, color-mix(in srgb, ${color.accent} 10%, transparent), transparent)`,
        },
      },
        React.createElement(EraBrandMark, { skin }),
        React.createElement('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 } },
          React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            React.createElement('span', { style: { fontSize: 15, fontWeight: 700 } }, `Era 第一次见面 · ${stepTitle}`),
            React.createElement(BadgePill, { tone: 'accent' }, `${step + 1} / ${total}`),
          ),
          React.createElement('div', { style: { fontSize: 11, color: color.textTertiary } },
            mode === 'forced' ? '手动重开，关闭不会重置完成状态' : '之后可在任意 Era 会话重新打开',
          ),
        ),
        React.createElement('button', {
          type: 'button',
          'aria-label': '关闭新手引导',
          title: '关闭（Esc）',
          onClick: onDismiss,
          style: {
            width: 28,
            height: 28,
            flex: 'none',
            border: 'none',
            borderRadius: radius.sm,
            background: 'transparent',
            color: color.textSecondary,
            fontSize: 18,
            lineHeight: 1,
            cursor: 'pointer',
          },
        }, '×'),
      ),
      // Step progress
      React.createElement('div', { style: { display: 'flex', alignItems: 'center', gap: 4, padding: '10px 16px 0' } },
        ...STEP_TITLES.map((title, index) => React.createElement('div', {
          key: title,
          title: `${index + 1}. ${title}`,
          style: {
            height: 4,
            flex: 1,
            borderRadius: 999,
            background: index <= step ? color.accent : color.bgLayer2,
            opacity: index === step ? 1 : index < step ? 0.55 : 1,
            transition: 'background-color 0.2s ease, opacity 0.2s ease',
          },
        })),
      ),
      // Body
      React.createElement('div', { className: 'era-scroll', style: { padding: '14px 16px', overflowY: 'auto', lineHeight: 1.65 } }, stepBody),
      // Footer
      React.createElement('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '11px 16px 13px',
          borderTop: `1px solid ${color.border1}`,
          flexWrap: 'wrap',
        },
      },
        React.createElement('div', { className: 'era-onboarding-skin-row', 'data-era-skin-row': 'true' },
          React.createElement('span', { className: 'era-onboarding-skin-label' }, '外观'),
          ...ERA_SKIN_IDS.map(id => React.createElement('button', {
            key: id,
            type: 'button',
            className: 'era-chip',
            'data-active': skin === id,
            'aria-pressed': skin === id,
            'data-era-action': `onboarding-skin-${id}`,
            onClick: () => { pickSkin(id) },
          }, ERA_SKIN_INFO[id].label)),
        ),
        React.createElement(EraButton, { variant: 'ghost', onClick: onDismiss, style: { height: 28, fontSize: 12 } }, '以后再说'),
        React.createElement('div', { style: { flex: 1 } }),
        step > 0
          ? React.createElement(EraButton, { onClick: () => { setStep(current => Math.max(0, current - 1)) }, style: { height: 28, fontSize: 12 } }, '上一步')
          : null,
        step < total - 1
          ? React.createElement(EraButton, { variant: 'primary', onClick: () => { setStep(current => Math.min(total - 1, current + 1)) }, style: { height: 28, fontSize: 12 } }, '下一步')
          : React.createElement(EraButton, { variant: 'primary', onClick: onDone, style: { height: 28, fontSize: 12 } }, '开始吧'),
      ),
    ),
  )

  return createPortal(modal, document.body)
}