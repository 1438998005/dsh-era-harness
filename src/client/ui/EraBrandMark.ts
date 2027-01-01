/**
 * Self-drawn brand emblem for the Era workspace. The glyph follows the active
 * skin (neutral mark for `host`, torii for the Reimu skins, star for Marisa)
 * and is pure vector — no official art, game assets or third-party artwork is
 * bundled. The container styling lives in `.era-brand-mark` (skin tokens).
 */

import * as React from 'react'
import type { EraSkinId } from '../skin.ts'

const HOST_GLYPH = ['M6 6.5h12', 'M6 12h8.5', 'M6 17.5h12'] as const
const TORII_GLYPH = ['M3.5 6.5h17', 'M5.5 10h13', 'M8 6.5v12', 'M16 6.5v12', 'M12 6.5v3.5'] as const
const STAR_GLYPH = ['M12 3.2l2.3 6.5 6.5 2.3-6.5 2.3L12 20.8l-2.3-6.5L3.2 12l6.5-2.3z'] as const
const STAR_DOT = ['M18.6 17.6l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z'] as const

function glyphFor(skin: EraSkinId): readonly string[] {
  if (skin === 'reimu-night' || skin === 'reimu-day') return TORII_GLYPH
  if (skin === 'marisa-night') return [...STAR_GLYPH, ...STAR_DOT]
  return HOST_GLYPH
}

export function EraBrandMark(props: { skin?: EraSkinId; size?: number; className?: string }): React.ReactElement {
  const skin = props.skin ?? 'host'
  const size = props.size ?? 32
  const glyph = glyphFor(skin)
  return React.createElement('span', {
    className: props.className !== undefined ? `era-brand-mark ${props.className}` : 'era-brand-mark',
    'data-era-brand': skin,
    'aria-hidden': 'true',
    style: { width: size, height: size, borderRadius: Math.max(6, Math.round(size * 0.31)) },
  }, React.createElement('svg', {
    width: Math.round(size * 0.58),
    height: Math.round(size * 0.58),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2.1,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    style: { display: 'block' },
  }, ...glyph.map((d, index) => React.createElement('path', { key: index, d }))))
}
