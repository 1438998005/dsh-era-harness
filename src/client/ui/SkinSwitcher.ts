/**
 * Skin picker for the Era workspace header: a compact trigger button with a
 * popover list of the four skins. Styling lives in `.era-skin-*` classes.
 *
 * Keyboard: opening focuses the active option; ArrowUp/ArrowDown/Home/End
 * move between options; Escape closes and returns focus to the trigger;
 * picking an option also returns focus to the trigger.
 */

import * as React from 'react'
import { useEffect, useRef, useState } from 'react'
import { ERA_SKIN_IDS, ERA_SKIN_INFO, ERA_SKIN_SWATCHES, type EraSkinId } from '../skin.ts'

const MENU_ID = 'era-skin-menu'

export function SkinSwatch(props: { skin: EraSkinId }): React.ReactElement {
  const swatch = ERA_SKIN_SWATCHES[props.skin] ?? ERA_SKIN_SWATCHES.host
  return React.createElement('span', {
    className: 'era-skin-swatch',
    'aria-hidden': 'true',
    style: { background: swatch.bg },
  }, React.createElement('span', { className: 'era-skin-swatch-dot', style: { background: swatch.accent } }))
}

export function SkinSwitcher(props: { skin: EraSkinId; onPick: (skin: EraSkinId) => void }): React.ReactElement {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLSpanElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const activeIndex = Math.max(0, ERA_SKIN_IDS.indexOf(props.skin))

  useEffect(() => {
    if (!open) return
    optionRefs.current[activeIndex]?.focus()
    const onMouseDown = (event: MouseEvent): void => {
      const wrap = wrapRef.current
      if (wrap !== null && event.target instanceof Node && wrap.contains(event.target)) return
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKeyDown)
    }
    // activeIndex is only read when the menu opens; re-running on skin changes
    // would steal focus while the menu is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>): void => {
    if (!open) return
    const items = optionRefs.current.filter((el): el is HTMLButtonElement => el !== null)
    if (items.length === 0) return
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    let next: number | null = null
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next !== null) {
      event.preventDefault()
      items[next]?.focus()
    }
  }

  const current = ERA_SKIN_INFO[props.skin] ?? ERA_SKIN_INFO.host
  return React.createElement('span', {
    className: 'era-skin-wrap',
    ref: wrapRef,
    onKeyDown: onMenuKeyDown,
  },
    React.createElement('button', {
      type: 'button',
      ref: triggerRef,
      className: 'era-btn era-skin-trigger',
      'data-era-action': 'skin-menu',
      'aria-haspopup': 'listbox',
      'aria-controls': MENU_ID,
      'aria-expanded': open,
      'aria-label': `外观皮肤：${current.label}`,
      title: `外观皮肤：${current.label}（${current.hint}）`,
      onClick: () => { setOpen(value => !value) },
    },
      React.createElement(SkinSwatch, { skin: props.skin }),
      React.createElement('span', { className: 'era-skin-trigger-label' }, current.label),
      React.createElement('span', { className: 'era-skin-caret', 'aria-hidden': 'true' }, '▾'),
    ),
    open
      ? React.createElement('div', { className: 'era-skin-menu', id: MENU_ID, role: 'listbox', 'aria-label': '外观皮肤' },
        ...ERA_SKIN_IDS.map((id, index) => {
          const info = ERA_SKIN_INFO[id]
          const active = id === props.skin
          return React.createElement('button', {
            key: id,
            type: 'button',
            ref: (el: HTMLButtonElement | null) => { optionRefs.current[index] = el },
            role: 'option',
            'aria-selected': active,
            className: 'era-skin-option',
            'data-active': active,
            'data-era-action': `skin-${id}`,
            onClick: () => {
              setOpen(false)
              props.onPick(id)
              triggerRef.current?.focus()
            },
          },
            React.createElement(SkinSwatch, { skin: id }),
            React.createElement('span', { className: 'era-skin-option-text' },
              React.createElement('span', { className: 'era-skin-option-label' }, info.label),
              React.createElement('span', { className: 'era-skin-option-hint' }, info.hint),
            ),
            active ? React.createElement('span', { className: 'era-skin-option-check', 'aria-hidden': 'true' }, '✓') : null,
          )
        }),
      )
      : null,
  )
}
