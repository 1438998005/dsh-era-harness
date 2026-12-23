/**
 * Minimal React primitives built with `createElement` (no JSX build step).
 * Visual styling lives in the shared `.era-ui` stylesheet from `../styles.ts`.
 */

import * as React from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { badgeStyle, cardStyle, color, inputStyle } from '../styles.ts'

export interface ButtonProps {
  children?: ReactNode
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  title?: string
  variant?: 'default' | 'primary' | 'ghost' | 'link' | 'soft'
  disabled?: boolean
  style?: CSSProperties
  className?: string
  'aria-label'?: string
  'data-era-action'?: string
  type?: 'button' | 'submit'
}

export function EraButton(props: ButtonProps): React.ReactElement {
  const variant = props.variant ?? 'default'
  return React.createElement('button', {
    type: props.type ?? 'button',
    onClick: props.disabled === true ? undefined : props.onClick,
    disabled: props.disabled === true,
    title: props.title,
    'aria-label': props['aria-label'],
    'data-era-action': props['data-era-action'],
    className: props.className !== undefined ? `era-btn ${props.className}` : 'era-btn',
    'data-variant': variant,
    style: props.style ?? {},
  }, props.children)
}

export function EraCard(props: { children?: ReactNode; style?: CSSProperties; onClick?: () => void; selected?: boolean; role?: string; 'aria-label'?: string; className?: string }): React.ReactElement {
  const style: CSSProperties = {
    ...cardStyle,
    ...(props.selected === true ? { borderColor: color.accent, boxShadow: `0 0 0 1px ${color.accent} inset` } : null),
    ...(props.onClick !== undefined ? { cursor: 'pointer' } : null),
    ...props.style,
  }
  return React.createElement('div', {
    className: props.className !== undefined ? `era-card ${props.className}` : 'era-card',
    style,
    onClick: props.onClick,
    role: props.role,
    'aria-label': props['aria-label'],
  }, props.children)
}

export function EraSection(props: { title?: ReactNode; children?: ReactNode; style?: CSSProperties; actions?: ReactNode }): React.ReactElement {
  return React.createElement('section', { style: { display: 'flex', flexDirection: 'column', gap: 8, ...props.style } },
    props.title !== undefined || props.actions !== undefined
      ? React.createElement('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
        React.createElement('div', { style: { fontWeight: 600, fontSize: 13, color: color.textPrimary } }, props.title),
        props.actions,
      )
      : null,
    props.children,
  )
}

export function EraBadge(props: { children?: ReactNode; style?: CSSProperties }): React.ReactElement {
  return React.createElement('span', { className: 'era-badge', style: { ...badgeStyle, ...props.style } }, props.children)
}

export function EraInput(props: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  style?: CSSProperties
  'aria-label'?: string
}): React.ReactElement {
  return React.createElement('input', {
    type: 'text',
    value: props.value,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value),
    placeholder: props.placeholder,
    'aria-label': props['aria-label'],
    className: 'era-input',
    style: { ...inputStyle, ...props.style },
  })
}

export function EraDivider(props: { style?: CSSProperties }): React.ReactElement {
  return React.createElement('div', { style: { height: 1, background: color.border1, margin: '4px 0', ...props.style } })
}

export function EraSpacer(): React.ReactElement {
  return React.createElement('div', { style: { flex: 1 } })
}

export function EraScrollArea(props: { children?: ReactNode; style?: CSSProperties }): React.ReactElement {
  return React.createElement('div', {
    className: 'era-scroll',
    style: {
      overflowY: 'auto',
      overflowX: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      paddingRight: 2,
      scrollbarWidth: 'thin',
      ...props.style,
    },
  }, props.children)
}