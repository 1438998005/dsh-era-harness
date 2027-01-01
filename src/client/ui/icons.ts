/**
 * Hand-drawn 24×24 stroke icons shared by the Era client UI. They follow
 * `currentColor`, so they pick up the active skin automatically.
 */

import * as React from 'react'

export type IconName =
  | 'home'
  | 'book'
  | 'kb'
  | 'memory'
  | 'update'
  | 'spark'
  | 'search'
  | 'arrowLeft'
  | 'arrowRight'
  | 'check'
  | 'copy'
  | 'refresh'
  | 'folder'
  | 'shield'
  | 'plus'
  | 'list'
  | 'edit'
  | 'trash'
  | 'undo'
  | 'clock'
  | 'download'

const ICON_PATHS: Record<IconName, readonly string[]> = {
  home: ['M3 10.5 12 3l9 7.5', 'M5 9.5V21h14V9.5', 'M9.5 21v-6h5v6'],
  book: ['M2 5.5A2 2 0 0 1 4 3.5h5v17H4a2 2 0 0 1-2-2z', 'M22 5.5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 0 2-2z'],
  kb: ['M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z', 'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6'],
  memory: ['M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7z', 'M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z', 'M5 14l.6 1.4L7 16l-1.4.6L5 18l-.6-1.4L3 16l1.4-.6z'],
  update: ['M20 11a8 8 0 0 0-14.6-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.6 4.5L20 16', 'M20 20v-4h-4'],
  spark: ['M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z', 'M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z'],
  search: ['M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14z', 'M20 20l-4-4'],
  arrowLeft: ['M19 12H5', 'M11 18l-6-6 6-6'],
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  check: ['M5 12.5l4.5 4.5L19 7'],
  copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
  refresh: ['M20 11a8 8 0 0 0-14.6-4.5L4 8', 'M4 4v4h4', 'M4 13a8 8 0 0 0 14.6 4.5L20 16', 'M20 20v-4h-4'],
  folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  shield: ['M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z', 'M9 12l2 2 4-4'],
  plus: ['M12 5v14', 'M5 12h14'],
  list: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  edit: ['M4 20h4l11-11-4-4L4 16z', 'M13.5 6.5l4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'],
  undo: ['M9 14L4 9l5-5', 'M4 9h10a6 6 0 0 1 0 12h-3'],
  clock: ['M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 20h16'],
}

export function Icon(props: { name: IconName; size?: number }): React.ReactElement {
  const size = props.size ?? 16
  return React.createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    style: { display: 'block', flex: 'none' },
  }, ...ICON_PATHS[props.name].map((d, index) => React.createElement('path', { key: index, d })))
}

/** Four-tile workspace glyph (「Era 工作台」 button + hero pill). */
export function WorkspaceGlyph(props: { size?: number }): React.ReactElement {
  const size = props.size ?? 12
  return React.createElement('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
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
