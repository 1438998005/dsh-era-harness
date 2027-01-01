/**
 * Theme regression for the Era client UI: `--era-*` token layering, skin
 * completeness, WCAG AA contrast for every theme (host light/dark + skins),
 * the skin runtime (attributes / storage / surface ref-count) and source
 * guards that keep `--dsw-*` and raw shadow colours out of components.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import {
  ERA_SKIN_ATTRIBUTE,
  ERA_SKIN_IDS,
  ERA_SKIN_INFO,
  ERA_SKIN_STORAGE_KEY,
  acquireEraSkin,
  applyEraSkin,
  currentEraSkin,
  isEraSkinId,
  normalizeEraSkin,
  readEraSkin,
  resetEraSkinStateForTests,
  setEraSkin,
  subscribeEraSkin,
  type EraSkinId,
} from '../src/client/skin.ts'
import type { StorageLike } from '../src/client/storage.ts'
import { ERA_CSS, color, font, radius } from '../src/client/styles.ts'

const CLIENT_ROOT = join(import.meta.dirname, '..', 'src', 'client')

const FIXTURE = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures', 'dsh-theme-tokens.json'), 'utf8'),
) as {
  source: string
  dshVersion: string
  capturedAt: string
  light: Record<string, string>
  dark: Record<string, string>
}

/** Every colour/shadow token a skin block must define explicitly. */
const REQUIRED_TOKENS = [
  '--era-bg',
  '--era-surface',
  '--era-surface-2',
  '--era-surface-3',
  '--era-text',
  '--era-muted',
  '--era-faint',
  '--era-dimmed',
  '--era-border',
  '--era-border-2',
  '--era-border-3',
  '--era-accent',
  '--era-accent-ink',
  '--era-accent-soft',
  '--era-primary-bg',
  '--era-primary-fg',
  '--era-primary-hover',
  '--era-hover',
  '--era-ok',
  '--era-warn',
  '--era-error',
  '--era-cat-basics',
  '--era-cat-kojo',
  '--era-cat-self',
  '--era-cat-workflow',
  '--era-cat-faq',
  '--era-tag-bg',
  '--era-tag-fg',
  '--era-brand-bg',
  '--era-brand-bg-2',
  '--era-brand-ink',
  '--era-brand-glow',
  '--era-mask',
  '--era-shadow-sm',
  '--era-shadow-md',
  '--era-shadow-hover',
  '--era-shadow-subtab',
  '--era-shadow-dialog',
] as const

/** Contrast-sensitive tokens that must differ between host light and dark. */
const DARK_OVERRIDES = [
  '--era-faint',
  '--era-dimmed',
  '--era-accent-ink',
  '--era-ok',
  '--era-warn',
  '--era-error',
  '--era-hover',
  '--era-shadow-sm',
  '--era-shadow-md',
  '--era-shadow-hover',
  '--era-shadow-subtab',
  '--era-shadow-dialog',
] as const

const CONTRAST_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['--era-text', '--era-bg'],
  ['--era-text', '--era-surface'],
  ['--era-text', '--era-surface-2'],
  ['--era-muted', '--era-bg'],
  ['--era-muted', '--era-surface'],
  ['--era-muted', '--era-surface-2'],
  ['--era-faint', '--era-bg'],
  ['--era-faint', '--era-surface'],
  ['--era-faint', '--era-surface-2'],
  ['--era-faint', '--era-surface-3'],
  ['--era-faint', '--era-accent-soft'],
  ['--era-dimmed', '--era-bg'],
  ['--era-dimmed', '--era-surface'],
  ['--era-dimmed', '--era-surface-2'],
  ['--era-dimmed', '--era-surface-3'],
  ['--era-accent-ink', '--era-bg'],
  ['--era-accent-ink', '--era-surface'],
  ['--era-accent-ink', '--era-accent-soft'],
  ['--era-primary-fg', '--era-primary-bg'],
  ['--era-primary-fg', '--era-primary-hover'],
  ['--era-ok', '--era-surface'],
  ['--era-warn', '--era-surface'],
  ['--era-error', '--era-surface'],
  ['--era-ok', '--era-surface-2'],
  ['--era-warn', '--era-surface-2'],
  ['--era-error', '--era-surface-2'],
  ['--era-cat-basics', '--era-surface'],
  ['--era-cat-kojo', '--era-surface'],
  ['--era-cat-self', '--era-surface'],
  ['--era-cat-workflow', '--era-surface'],
  ['--era-cat-faq', '--era-surface'],
  ['--era-cat-basics', '--era-surface-2'],
  ['--era-cat-kojo', '--era-surface-2'],
  ['--era-cat-self', '--era-surface-2'],
  ['--era-cat-workflow', '--era-surface-2'],
  ['--era-cat-faq', '--era-surface-2'],
  ['--era-tag-fg', '--era-tag-bg'],
  ['--era-brand-ink', '--era-brand-bg'],
  ['--era-brand-ink', '--era-brand-bg-2'],
  ['--era-text', '--era-accent-soft'],
  ['--era-muted', '--era-accent-soft'],
]

// ── CSS parsing ──────────────────────────────────────────────────────────────

function cssBlock(css: string, pattern: RegExp): string {
  const match = pattern.exec(css)
  assert.ok(match !== null, `missing CSS block for ${String(pattern)}`)
  return match[1] ?? ''
}

function parseDecls(block: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of block.split(';')) {
    const index = part.indexOf(':')
    if (index < 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (key.startsWith('--')) out.set(key, value)
  }
  return out
}

function skinBlockPattern(id: string): RegExp {
  return new RegExp(
    `:root\\[data-era-skin="${id}"\\]\\s+\\.era-ui:not\\(\\[data-era-skin="host"\\]\\),\\s*body\\[data-era-skin="${id}"\\]\\s+\\.era-ui:not\\(\\[data-era-skin="host"\\]\\)\\s*\\{([^}]*)\\}`,
  )
}

const BASE_BLOCK = cssBlock(ERA_CSS, /\.era-ui\s*\{([^}]*)\}/)
const DARK_BLOCK = cssBlock(ERA_CSS, /body\[data-ds-dark-theme\]\s+\.era-ui\s*\{([^}]*)\}/)
const BASE_DECLS = parseDecls(BASE_BLOCK)
const DARK_DECLS = parseDecls(DARK_BLOCK)
const SKIN_BLOCKS: Record<string, string> = {}
const SKIN_DECLS: Record<string, Map<string, string>> = {}
for (const id of ERA_SKIN_IDS) {
  if (id === 'host') continue
  const block = cssBlock(ERA_CSS, skinBlockPattern(id))
  SKIN_BLOCKS[id] = block
  SKIN_DECLS[id] = parseDecls(block)
}

// ── Colour maths (sRGB + color-mix) ──────────────────────────────────────────

interface RGBA {
  r: number
  g: number
  b: number
  a: number
}

function parseColor(text: string): RGBA {
  const value = text.trim()
  const hex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value)
  if (hex !== null) {
    const digits = hex[1]!
    if (digits.length === 3) {
      return {
        r: parseInt(digits[0]! + digits[0]!, 16),
        g: parseInt(digits[1]! + digits[1]!, 16),
        b: parseInt(digits[2]! + digits[2]!, 16),
        a: 1,
      }
    }
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: 1,
    }
  }
  const rgb = /^rgba?\(([^)]*)\)$/.exec(value)
  if (rgb !== null) {
    const parts = rgb[1]!.split(',').map(part => Number(part.trim()))
    assert.ok(parts.length === 3 || parts.length === 4, `bad rgb(): ${value}`)
    return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 }
  }
  throw new Error(`unsupported colour: ${value}`)
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index]!
    if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function evalColor(input: string): RGBA {
  const value = input.trim()
  if (value.startsWith('color-mix(') && value.endsWith(')')) {
    const args = splitTopLevel(value.slice('color-mix('.length, -1), ',').map(arg => arg.trim())
    assert.equal(args.length, 3, `color-mix expects 3 arguments: ${value}`)
    assert.equal(args[0], 'in srgb', `only sRGB color-mix is supported: ${value}`)
    const weighted = (arg: string): { color: RGBA; weight: number | undefined } => {
      const match = /^(.*)\s+(\d+(?:\.\d+)?)%$/.exec(arg)
      if (match !== null) return { color: parseColor(match[1]!.trim()), weight: Number(match[2]) }
      return { color: parseColor(arg), weight: undefined }
    }
    const first = weighted(args[1]!)
    const second = weighted(args[2]!)
    let wa: number
    let wb: number
    if (first.weight === undefined && second.weight === undefined) {
      wa = 50
      wb = 50
    } else if (first.weight === undefined) {
      wb = second.weight!
      wa = 100 - wb
    } else if (second.weight === undefined) {
      wa = first.weight
      wb = 100 - wa
    } else {
      wa = first.weight
      wb = second.weight
    }
    const total = wa + wb
    assert.ok(total > 0, `color-mix weights must be positive: ${value}`)
    const pa = wa / total
    const pb = wb / total
    const alpha = first.color.a * pa + second.color.a * pb
    if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 }
    return {
      r: (first.color.r * first.color.a * pa + second.color.r * second.color.a * pb) / alpha,
      g: (first.color.g * first.color.a * pa + second.color.g * second.color.a * pb) / alpha,
      b: (first.color.b * first.color.a * pa + second.color.b * second.color.a * pb) / alpha,
      a: alpha,
    }
  }
  return parseColor(value)
}

function compositeOver(fg: RGBA, bg: RGBA): RGBA {
  const a = fg.a
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  }
}

function luminance(color: RGBA): number {
  const channel = (value: number): number => {
    const s = value / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
}

function contrastRatio(fg: RGBA, bg: RGBA): number {
  assert.equal(bg.a, 1, 'background must be opaque for contrast checks')
  const front = compositeOver(fg, bg)
  const l1 = luminance(front)
  const l2 = luminance(bg)
  const high = Math.max(l1, l2)
  const low = Math.min(l1, l2)
  return (high + 0.05) / (low + 0.05)
}

function resolveVars(input: string, lookup: (name: string) => string | undefined, stack: Set<string>): string {
  let result = ''
  let cursor = 0
  while (cursor < input.length) {
    const start = input.indexOf('var(', cursor)
    if (start < 0) {
      result += input.slice(cursor)
      break
    }
    result += input.slice(cursor, start)
    let depth = 0
    let end = start + 3
    for (; end < input.length; end += 1) {
      const ch = input[end]!
      if (ch === '(') depth += 1
      else if (ch === ')') {
        depth -= 1
        if (depth === 0) break
      }
    }
    const inner = input.slice(start + 4, end)
    const args = splitTopLevel(inner, ',')
    const name = args[0]!.trim()
    const fallback = args.length > 1 ? args.slice(1).join(',').trim() : undefined
    const value = lookup(name)
    if (value !== undefined) result += resolveVars(value, lookup, stack)
    else if (fallback !== undefined) result += resolveVars(fallback, lookup, stack)
    else result += `var(${inner})`
    cursor = end + 1
  }
  return result
}

function themeColors(decls: Map<string, string>, hostTokens: Record<string, string>): Record<string, RGBA> {
  const cache = new Map<string, string>()
  const resolveName = (name: string, stack: Set<string>): string | undefined => {
    if (name.startsWith('--dsw-')) return hostTokens[name]
    if (!name.startsWith('--era-')) return undefined
    const cached = cache.get(name)
    if (cached !== undefined) return cached
    const value = decls.get(name)
    if (value === undefined) return undefined
    assert.ok(!stack.has(name), `circular token reference at ${name}`)
    stack.add(name)
    const resolved = resolveVars(value, next => resolveName(next, stack), stack)
    stack.delete(name)
    cache.set(name, resolved)
    return resolved
  }
  const colors: Record<string, RGBA> = {}
  for (const key of decls.keys()) {
    if (!key.startsWith('--era-')) continue
    const resolved = resolveName(key, new Set())
    if (resolved === undefined) continue
    try {
      colors[key] = evalColor(resolved)
    } catch {
      // Shadows / non-colour tokens are validated elsewhere.
    }
  }
  return colors
}

function merged(base: Map<string, string>, overrides: Map<string, string>): Map<string, string> {
  return new Map([...base, ...overrides])
}

const THEMES: Record<string, Record<string, RGBA>> = {
  'host-light': themeColors(BASE_DECLS, FIXTURE.light),
  'host-dark': themeColors(merged(BASE_DECLS, DARK_DECLS), FIXTURE.dark),
  ...Object.fromEntries(
    Object.entries(SKIN_DECLS).map(([id, decls]) => [id, themeColors(decls, {})]),
  ),
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('theme token layering', () => {
  test('host fixture is pinned to a documented dsh theme stylesheet', () => {
    assert.match(FIXTURE.source, /dsh-client-ui-theme\/src\/styles\/design-platform\.css$/)
    assert.match(FIXTURE.dshVersion, /^0\.3\.0-rc\.\d+$/)
    assert.match(FIXTURE.capturedAt, /^\d{4}-\d{2}-\d{2}$/)
    assert.equal(FIXTURE.light['--dsw-alias-bg-base'], 'rgb(255, 255, 255)')
    assert.equal(FIXTURE.dark['--dsw-alias-bg-base'], 'rgb(21, 21, 23)')
    assert.equal(FIXTURE.light['--dsw-alias-button-primary-fill'], 'rgb(15, 17, 21)')
    assert.equal(FIXTURE.dark['--dsw-alias-label-primary-foreground'], 'rgb(15, 17, 21)')
  })

  test('.era-ui maps every --era-* token and anchors the host pairings', () => {
    for (const token of REQUIRED_TOKENS) {
      assert.ok(BASE_DECLS.has(token), `.era-ui is missing ${token}`)
    }
    const expectHostVar: Record<string, string> = {
      '--era-bg': '--dsw-alias-bg-base',
      '--era-surface': '--dsw-alias-bg-layer-1',
      '--era-surface-2': '--dsw-alias-bg-layer-2',
      '--era-surface-3': '--dsw-alias-bg-layer-3',
      '--era-text': '--dsw-alias-label-primary',
      '--era-muted': '--dsw-alias-label-secondary',
      '--era-faint': '--dsw-alias-label-tertiary',
      '--era-border': '--dsw-alias-border-l1',
      '--era-border-2': '--dsw-alias-border-l2',
      '--era-border-3': '--dsw-alias-border-l3',
      '--era-accent': '--dsw-alias-state-business-primary',
      '--era-accent-ink': '--dsw-alias-state-business-primary',
      '--era-primary-bg': '--dsw-alias-button-primary-fill',
      '--era-primary-fg': '--dsw-alias-label-primary-foreground',
      '--era-primary-hover': '--dsw-alias-button-primary-hover',
      '--era-hover': '--dsw-alias-interactive-bg-hover',
      '--era-ok': '--dsw-alias-state-success-primary',
      '--era-warn': '--dsw-alias-state-warn-label',
      '--era-error': '--dsw-alias-state-error-primary',
      '--era-mask': '--dsw-alias-bg-mask-1',
    }
    for (const [token, hostVar] of Object.entries(expectHostVar)) {
      assert.ok(BASE_DECLS.get(token)?.includes(hostVar) === true, `${token} should map to ${hostVar}`)
    }
    assert.ok(BASE_DECLS.get('--era-accent-soft')?.includes('color-mix(') === true)
    assert.ok(BASE_DECLS.get('--era-cat-basics')?.includes('--era-accent-ink') === true)
    assert.ok(BASE_DECLS.get('--era-cat-kojo')?.includes('--era-warn') === true)
    assert.ok(BASE_DECLS.get('--era-cat-self')?.includes('--era-ok') === true)
    assert.ok(BASE_DECLS.get('--era-cat-faq')?.includes('--era-error') === true)
    assert.ok(BASE_DECLS.get('--era-brand-ink')?.includes('--era-primary-fg') === true)
  })

  test('unsafe host tokens are never referenced in CSS or the colour map', () => {
    const code = ERA_CSS
    assert.ok(!code.includes('--dsw-alias-label-on-color'))
    assert.ok(!code.includes('--dsw-alias-brand-primary'))
    for (const [key, value] of Object.entries(color)) {
      assert.ok(value.startsWith('var(--era-'), `color.${key} must go through --era-* first`)
      assert.ok(!value.includes('--dsw-alias-label-on-color'), `color.${key} uses label-on-color`)
      assert.ok(!value.includes('--dsw-alias-brand-primary'), `color.${key} uses brand-primary`)
    }
    assert.match(color.brand, /--dsw-alias-button-primary-fill/)
    assert.match(color.brandText, /--dsw-alias-label-primary-foreground/)
    assert.match(color.brandHover, /--dsw-alias-button-primary-hover/)
    assert.match(color.accent, /--dsw-alias-state-business-primary/)
    assert.match(color.accentInk, /^var\(--era-accent-ink/)
    assert.match(color.catKojo, /^var\(--era-cat-kojo/)
  })

  test('radius and font helpers resolve through the --era-* layer', () => {
    for (const token of [
      '--era-radius-xs',
      '--era-radius-sm',
      '--era-radius-md',
      '--era-radius-lg',
      '--era-radius-panel',
      '--era-radius-xl',
      '--era-font',
      '--era-mono',
    ]) {
      assert.ok(BASE_DECLS.has(token), `.era-ui is missing ${token}`)
    }
    for (const [key, value] of Object.entries(radius)) {
      assert.ok(value.startsWith(`var(--era-radius-${key},`), `radius.${key} must go through --era-radius-* first`)
      assert.ok(value.includes('--dsw-radius-'), `radius.${key} should keep the host fallback`)
    }
    assert.ok(font.family.startsWith('var(--era-font,') && font.family.includes('--dsw-font-family'))
    assert.ok(font.mono.startsWith('var(--era-mono,') && font.mono.includes('--dsw-font-mono'))
  })

  test('dark host overrides the contrast-sensitive tokens', () => {
    for (const token of DARK_OVERRIDES) {
      assert.ok(DARK_DECLS.has(token), `dark host block is missing ${token}`)
    }
    assert.ok(DARK_DECLS.get('--era-faint')?.includes('--dsw-alias-label-tertiary') === true)
    assert.ok(DARK_DECLS.get('--era-accent-ink')?.includes('--dsw-alias-state-business-primary') === true)
    assert.ok(DARK_DECLS.get('--era-ok')?.includes('--dsw-alias-state-success-primary') === true)
    assert.ok(DARK_DECLS.get('--era-warn')?.includes('--dsw-alias-state-warn-label') === true)
    assert.ok(DARK_DECLS.get('--era-error')?.includes('--dsw-alias-state-error-primary') === true)
  })
})

describe('skin definitions', () => {
  test('skin registry exposes host plus three character skins', () => {
    assert.deepEqual([...ERA_SKIN_IDS], ['host', 'reimu-night', 'reimu-day', 'marisa-night'])
    for (const id of ERA_SKIN_IDS) {
      assert.equal(isEraSkinId(id), true)
      assert.equal(ERA_SKIN_INFO[id].id, id)
      assert.ok(ERA_SKIN_INFO[id].label.length > 0)
      assert.ok(ERA_SKIN_INFO[id].hint.length > 0)
    }
    assert.equal(ERA_SKIN_INFO.host.tone, 'auto')
    assert.equal(ERA_SKIN_INFO['reimu-night'].tone, 'dark')
    assert.equal(ERA_SKIN_INFO['reimu-day'].tone, 'light')
    assert.equal(ERA_SKIN_INFO['marisa-night'].tone, 'dark')
    for (const bad of ['', 'dark', 'reimu', 'HOST', null, undefined, 42, {}]) {
      assert.equal(isEraSkinId(bad), false)
      assert.equal(normalizeEraSkin(bad), 'host')
    }
  })

  test('every skin block defines the full token set and is self-contained', () => {
    for (const id of ERA_SKIN_IDS) {
      if (id === 'host') continue
      const decls = SKIN_DECLS[id]!
      for (const token of REQUIRED_TOKENS) {
        assert.ok(decls.has(token), `skin ${id} is missing ${token}`)
      }
      assert.ok(!SKIN_BLOCKS[id]!.includes('--dsw-'), `skin ${id} must not reference host tokens`)
      assert.match(SKIN_BLOCKS[id]!, new RegExp(`color-scheme:\\s*${ERA_SKIN_INFO[id].tone}`))
      assert.ok(ERA_CSS.includes(`[data-era-skin="${id}"]`), `missing html/body selector pair for ${id}`)
    }
  })

  test('skin blocks are scoped to .era-ui so non-Era views are untouched', () => {
    for (const id of ERA_SKIN_IDS) {
      if (id === 'host') continue
      assert.ok(ERA_CSS.includes(`:root[data-era-skin="${id}"] .era-ui:not([data-era-skin="host"])`))
      assert.ok(ERA_CSS.includes(`body[data-era-skin="${id}"] .era-ui:not([data-era-skin="host"])`))
    }
    assert.ok(!/:root\[data-era-skin="[^"]+"\]\s*\{/.test(ERA_CSS), 'skin selectors must not target :root alone')
    for (const globalOnly of ['DetailSection.ts', 'ActivationNote.ts']) {
      const source = readFileSync(join(CLIENT_ROOT, globalOnly), 'utf8')
      assert.ok(source.includes(`'data-era-skin': 'host'`), `${globalOnly} must opt out of Era skins`)
    }
  })
})

describe('WCAG contrast', () => {
  test('every theme meets AA (>= 4.5) on all semantic pairs', () => {
    const names = Object.keys(THEMES)
    assert.ok(names.length >= 5, `expected host-light, host-dark and 3 skins, got ${names.join(', ')}`)
    const failures: string[] = []
    let worst = { ratio: Number.POSITIVE_INFINITY, theme: '', fg: '', bg: '' }
    for (const [theme, palette] of Object.entries(THEMES)) {
      for (const [fg, bg] of CONTRAST_PAIRS) {
        const fgColor = palette[fg]
        const bgColor = palette[bg]
        assert.ok(fgColor !== undefined, `${theme} is missing ${fg}`)
        assert.ok(bgColor !== undefined, `${theme} is missing ${bg}`)
        const ratio = contrastRatio(fgColor, bgColor)
        if (ratio < worst.ratio) worst = { ratio, theme, fg, bg }
        if (ratio < 4.5) failures.push(`${theme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`)
      }
    }
    assert.deepEqual(failures, [], `contrast failures:\n${failures.join('\n')}`)
    assert.ok(worst.ratio >= 4.5, `worst pair ${worst.theme} ${worst.fg}/${worst.bg} = ${worst.ratio.toFixed(2)}`)
  })

  test('active chip counts are not faded below the tested accent pair', () => {
    // The active chip count inherits --era-accent-ink on --era-accent-soft, which
    // is already 4.72:1 in host light; any opacity fade pushes it under AA.
    const rule = /\.era-chip\[data-active="true"\]\s+\.era-chip-count\s*\{([^}]*)\}/.exec(ERA_CSS)
    assert.ok(rule !== null, 'active chip count rule not found')
    assert.match(rule[1]!, /color:\s*inherit/)
    assert.ok(!/opacity\s*:\s*(0?\.\d+|0)\b/.test(rule[1]!), 'active chip count must not fade its text')
  })

  test('host light actually darkens the raw status tokens (guard against regression)', () => {
    const rawLight = FIXTURE.light
    assert.equal(rawLight['--dsw-alias-state-success-primary'], 'rgb(34, 197, 94)')
    const palette = THEMES['host-light']!
    const surface = palette['--era-surface']!
    // Raw green on white is ~2.3:1; the derived --era-ok must clear 4.5.
    assert.ok(contrastRatio(parseColor(rawLight['--dsw-alias-state-success-primary']!), surface) < 3)
    assert.ok(contrastRatio(palette['--era-ok']!, surface) >= 4.5)
  })
})

describe('skin runtime', () => {
  function memoryStorage(): StorageLike & { map: Map<string, string>; fail?: boolean } {
    const map = new Map<string, string>()
    return {
      map,
      getItem(key) { if (this.fail === true) throw new Error('blocked'); return map.get(key) ?? null },
      setItem(key, value) { if (this.fail === true) throw new Error('quota'); map.set(key, value) },
      removeItem(key) { map.delete(key) },
    }
  }

  function installFakeDocument(): { attrs: { html: Map<string, string>; body: Map<string, string> }; restore: () => void } {
    const attrs = { html: new Map<string, string>(), body: new Map<string, string>() }
    const make = (target: Map<string, string>) => ({
      setAttribute(name: string, value: string) { target.set(name, String(value)) },
      getAttribute(name: string) { return target.get(name) ?? null },
      removeAttribute(name: string) { target.delete(name) },
    })
    const previous = (globalThis as { document?: unknown }).document
    ;(globalThis as { document?: unknown }).document = {
      documentElement: make(attrs.html),
      body: make(attrs.body),
    }
    return {
      attrs,
      restore: () => {
        if (previous === undefined) delete (globalThis as { document?: unknown }).document
        else (globalThis as { document?: unknown }).document = previous
      },
    }
  }

  test('applyEraSkin mirrors the skin onto html and body and clears it for host', () => {
    resetEraSkinStateForTests()
    assert.equal(typeof (globalThis as { document?: unknown }).document, 'undefined')
    assert.doesNotThrow(() => { applyEraSkin('reimu-night') })
    assert.equal(currentEraSkin(), 'reimu-night')
    const fake = installFakeDocument()
    try {
      applyEraSkin('reimu-night')
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'reimu-night')
      assert.equal(fake.attrs.body.get(ERA_SKIN_ATTRIBUTE), 'reimu-night')
      applyEraSkin('marisa-night')
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'marisa-night')
      assert.equal(fake.attrs.body.get(ERA_SKIN_ATTRIBUTE), 'marisa-night')
      applyEraSkin('host')
      assert.equal(fake.attrs.html.has(ERA_SKIN_ATTRIBUTE), false)
      assert.equal(fake.attrs.body.has(ERA_SKIN_ATTRIBUTE), false)
      applyEraSkin('not-a-skin' as EraSkinId)
      assert.equal(fake.attrs.html.has(ERA_SKIN_ATTRIBUTE), false)
      assert.equal(currentEraSkin(), 'host')
    } finally {
      fake.restore()
    }
  })

  test('only explicit non-default choices are persisted; invalid or failing storage falls back safely', () => {
    resetEraSkinStateForTests()
    const storage = memoryStorage()
    assert.equal(readEraSkin(storage), 'host')
    assert.equal(storage.map.has(ERA_SKIN_STORAGE_KEY), false)

    setEraSkin('reimu-night', storage)
    assert.equal(storage.map.get(ERA_SKIN_STORAGE_KEY), 'reimu-night')
    assert.equal(readEraSkin(storage), 'reimu-night')

    setEraSkin('host', storage)
    assert.equal(storage.map.has(ERA_SKIN_STORAGE_KEY), false)
    assert.equal(readEraSkin(storage), 'host')

    resetEraSkinStateForTests()
    storage.map.set(ERA_SKIN_STORAGE_KEY, 'garbage')
    assert.equal(readEraSkin(storage), 'host')

    resetEraSkinStateForTests()
    const failing = memoryStorage()
    failing.fail = true
    assert.equal(readEraSkin(failing), 'host')
    assert.doesNotThrow(() => { setEraSkin('marisa-night', failing) })
    assert.equal(readEraSkin(failing), 'marisa-night')
    assert.equal(currentEraSkin(), 'marisa-night')
    assert.doesNotThrow(() => { setEraSkin('host', failing) })
    assert.equal(readEraSkin(failing), 'host')
  })

  test('an in-memory choice wins over a stale stored value when writes fail', () => {
    resetEraSkinStateForTests()
    const map = new Map<string, string>([[ERA_SKIN_STORAGE_KEY, 'reimu-day']])
    const readOnlyWrites: StorageLike = {
      getItem: (key) => map.get(key) ?? null,
      setItem: () => { throw new Error('quota') },
      removeItem: () => { throw new Error('quota') },
    }
    const fake = installFakeDocument()
    try {
      assert.equal(readEraSkin(readOnlyWrites), 'reimu-day')
      setEraSkin('marisa-night', readOnlyWrites)
      assert.equal(map.get(ERA_SKIN_STORAGE_KEY), 'reimu-day', 'storage could not be updated')
      assert.equal(readEraSkin(readOnlyWrites), 'marisa-night', 'in-memory choice must win')
      // A remount cycle re-reads the skin: it must keep the in-memory choice.
      const release = acquireEraSkin()
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'marisa-night')
      release()
      const again = acquireEraSkin()
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'marisa-night')
      again()
    } finally {
      fake.restore()
      resetEraSkinStateForTests()
    }
  })

  test('surfaces ref-count: first mount applies, last unmount clears the attribute', () => {
    resetEraSkinStateForTests()
    const fake = installFakeDocument()
    try {
      let notifications = 0
      const unsubscribe = subscribeEraSkin(() => { notifications += 1 })
      setEraSkin('reimu-day', undefined)
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'reimu-day')
      assert.equal(fake.attrs.body.get(ERA_SKIN_ATTRIBUTE), 'reimu-day')

      const releaseOne = acquireEraSkin()
      const releaseTwo = acquireEraSkin()
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'reimu-day')
      releaseOne()
      releaseOne()
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'reimu-day', 'still mounted by the second surface')
      releaseTwo()
      assert.equal(fake.attrs.html.has(ERA_SKIN_ATTRIBUTE), false)
      assert.equal(fake.attrs.body.has(ERA_SKIN_ATTRIBUTE), false)
      assert.equal(currentEraSkin(), 'host')
      assert.ok(notifications >= 3)
      unsubscribe()
    } finally {
      fake.restore()
      resetEraSkinStateForTests()
    }
  })

  test('stored skin is applied on first acquire and cleared after the last release', () => {
    resetEraSkinStateForTests()
    const fake = installFakeDocument()
    const storage = memoryStorage()
    storage.map.set(ERA_SKIN_STORAGE_KEY, 'marisa-night')
    const previousStorage = (globalThis as { localStorage?: unknown }).localStorage
    ;(globalThis as { localStorage?: unknown }).localStorage = storage
    try {
      const release = acquireEraSkin()
      assert.equal(fake.attrs.html.get(ERA_SKIN_ATTRIBUTE), 'marisa-night')
      assert.equal(fake.attrs.body.get(ERA_SKIN_ATTRIBUTE), 'marisa-night')
      release()
      assert.equal(fake.attrs.html.has(ERA_SKIN_ATTRIBUTE), false)
    } finally {
      if (previousStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage
      else (globalThis as { localStorage?: unknown }).localStorage = previousStorage
      fake.restore()
      resetEraSkinStateForTests()
    }
  })
})

describe('client source guards', () => {
  function stripComments(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  }

  async function clientFiles(): Promise<string[]> {
    const files: string[] = []
    async function walk(dir: string): Promise<void> {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.name.endsWith('.ts')) files.push(full)
      }
    }
    await walk(CLIENT_ROOT)
    return files
  }

  test('only styles.ts may mention --dsw-* tokens or raw black shadows', async () => {
    const files = await clientFiles()
    assert.ok(files.length >= 10)
    for (const file of files) {
      const relative = file.slice(CLIENT_ROOT.length + 1).replaceAll('\\', '/')
      if (relative === 'styles.ts') continue
      const text = stripComments(await readFile(file, 'utf8'))
      assert.ok(!text.includes('--dsw-'), `${relative} references host tokens directly`)
      assert.ok(!/rgba\(\s*0\s*,\s*0\s*,\s*0/.test(text), `${relative} hardcodes a black rgba shadow`)
      assert.ok(!text.includes('#8b5cf6'), `${relative} hardcodes the old brand gradient stop`)
    }
  })

  test('styles.ts keeps the unsafe host pairings out of the stylesheet', async () => {
    const text = stripComments(await readFile(join(CLIENT_ROOT, 'styles.ts'), 'utf8'))
    assert.ok(!text.includes('--dsw-alias-label-on-color'))
    assert.ok(!text.includes('--dsw-alias-brand-primary'))
    assert.ok(!text.includes('#8b5cf6'))
    assert.match(text, /\.era-brand-mark\s*\{[^}]*--era-brand-bg/)
    assert.match(text, /\.era-brand-mark\s*\{[^}]*--era-brand-ink/)
  })

  test('the onboarding backdrop carries .era-ui so --era-mask resolves', async () => {
    const source = await readFile(join(CLIENT_ROOT, 'OnboardingDialog.ts'), 'utf8')
    const backdrop = /'data-era-onboarding':\s*'true'[\s\S]{0,600}?style:/.exec(source)
    assert.ok(backdrop !== null, 'onboarding backdrop element not found')
    assert.ok(backdrop[0].includes("className: 'era-ui'"), 'backdrop must be inside .era-ui scope')
    assert.ok(source.includes('background: color.mask'))
  })

  test('skin state stays scoped to Era-gated components', async () => {
    const files = await clientFiles()
    const consumers: string[] = []
    for (const file of files) {
      const text = await readFile(file, 'utf8')
      if (/useEraSkin(Control|Surface)\(/.test(text)) {
        consumers.push(file.slice(CLIENT_ROOT.length + 1).replaceAll('\\', '/'))
      }
    }
    for (const expected of [
      'GuidePage.ts',
      'OnboardingDialog.ts',
      'OnboardingHost.ts',
      'GuideButton.ts',
      'HeroOptions.ts',
      'GuideHint.ts',
    ]) {
      assert.ok(consumers.includes(expected), `${expected} should acquire the Era skin surface`)
    }
    for (const globalOnly of ['DetailSection.ts', 'ActivationNote.ts', 'index.ts']) {
      assert.ok(!consumers.includes(globalOnly), `${globalOnly} is global (non-Era) and must not apply skins`)
    }
    const indexSource = await readFile(join(CLIENT_ROOT, 'index.ts'), 'utf8')
    assert.ok(!indexSource.includes('applyEraSkin'), 'applyEraSkin must not run at plugin apply time')
  })
})
