/**
 * Minimal React primitives built with `createElement` (no JSX build step).
 * Styling comes from inline objects in `../styles.ts`.
 */

import * as React from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  badgeStyle,
  baseTextStyle,
  buttonBaseStyle,
  cardStyle,
  color,
  ghostButtonStyle,
  inputStyle,
  primaryButtonStyle,
  radius,
} from '../styles.ts'

export interface ButtonProps {
  children?: ReactNode
  onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
  title?: string
  variant?: 'default' | 'primary' | 'ghost' | 'link'
  disabled?: boolean
  style?: CSSProperties
  'aria-label'?: string
  'data-era-action'?: string
  type?: 'button' | 'submit'
}

export function EraButton(props: ButtonProps): React.ReactElement {
  const variant = props.variant ?? 'default'
  const base = variant === 'primary'
    ? primaryButtonStyle
    : variant === 'ghost'
      ? ghostButtonStyle
      : variant === 'link'
        ? { ...ghostButtonStyle, padding: 0, height: 'auto', color: color.brand, textDecoration: 'underline' }
        : buttonBaseStyle
  const style: CSSProperties = {
    ...base,
    ...(props.disabled === true ? { opacity: 0.5, cursor: 'not-allowed' } : null),
    ...props.style,
  }
  return React.createElement('button', {
    type: props.type ?? 'button',
    onClick: props.disabled === true ? undefined : props.onClick,
    disabled: props.disabled === true,
    title: props.title,
    'aria-label': props['aria-label'],
    'data-era-action': props['data-era-action'],
    style,
  }, props.children)
}

export function EraCard(props: { children?: ReactNode; style?: CSSProperties; onClick?: () => void; selected?: boolean; role?: string; 'aria-label'?: string }): React.ReactElement {
  const style: CSSProperties = {
    ...cardStyle,
    ...(props.selected === true ? { borderColor: color.brand, boxShadow: `0 0 0 1px ${color.brand} inset` } : null),
    ...(props.onClick !== undefined ? { cursor: 'pointer' } : null),
    ...props.style,
  }
  return React.createElement('div', {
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
        React.createElement('div', { style: { ...baseTextStyle, fontWeight: 600, fontSize: 13 } }, props.title),
        props.actions,
      )
      : null,
    props.children,
  )
}

export function EraBadge(props: { children?: ReactNode; style?: CSSProperties }): React.ReactElement {
  return React.createElement('span', { style: { ...badgeStyle, ...props.style } }, props.children)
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
    style: {
      overflowY: 'auto',
      overflowX: 'hidden',
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      paddingRight: 2,
      scrollbarWidth: 'thin',
      borderRadius: radius.sm,
      ...props.style,
    },
  }, props.children)
}