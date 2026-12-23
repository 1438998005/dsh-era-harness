/**
 * Inline style tokens mapped onto the host's `--dsw-*` CSS variables, each
 * with a safe fallback so the UI still looks reasonable outside the desktop
 * theme. No stylesheets or CSS build step involved.
 */

export const color = {
  bgBase: 'var(--dsw-alias-bg-base, #ffffff)',
  bgLayer1: 'var(--dsw-alias-bg-layer-1, #f7f7f8)',
  bgLayer2: 'var(--dsw-alias-bg-layer-2, #efeff2)',
  bgLayer3: 'var(--dsw-alias-bg-layer-3, #e6e6ea)',
  textPrimary: 'var(--dsw-alias-label-primary, #1c1c1e)',
  textSecondary: 'var(--dsw-alias-label-secondary, #55565a)',
  textTertiary: 'var(--dsw-alias-label-tertiary, #8a8b90)',
  dimmed: 'var(--dsw-alias-label-dimmed, #9b9ca1)',
  border1: 'var(--dsw-alias-border-l1, rgba(0,0,0,0.10))',
  border2: 'var(--dsw-alias-border-l2, rgba(0,0,0,0.16))',
  brand: 'var(--dsw-alias-brand-primary, #4f6ef7)',
  brandText: 'var(--dsw-alias-label-on-color, #ffffff)',
  success: 'var(--dsw-alias-state-success-primary, #2f9e5f)',
  warn: 'var(--dsw-alias-state-warn-label, #b7791f)',
  error: 'var(--dsw-alias-label-error, #d64545)',
  mask: 'var(--dsw-alias-bg-mask-1, rgba(0,0,0,0.35))',
  hover: 'var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.05))',
}

export const radius = {
  xs: 'var(--dsw-radius-xs, 4px)',
  sm: 'var(--dsw-radius-sm, 6px)',
  md: 'var(--dsw-radius-md, 8px)',
  lg: 'var(--dsw-radius-lg, 12px)',
  panel: 'var(--dsw-radius-panel, 14px)',
  xl: 'var(--dsw-radius-xl, 18px)',
}

export const font = {
  family: 'var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif)',
  mono: 'var(--dsw-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace)',
}

export const baseTextStyle = {
  color: color.textPrimary,
  fontFamily: font.family,
  fontSize: 13,
  lineHeight: 1.6,
}

export const buttonBaseStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 4,
  height: 26,
  padding: '0 9px',
  borderRadius: radius.sm,
  border: `1px solid ${color.border2}`,
  background: color.bgLayer1,
  color: color.textPrimary,
  fontFamily: font.family,
  fontSize: 12,
  lineHeight: 1,
  cursor: 'pointer',
  whiteSpace: 'nowrap' as const,
}

export const primaryButtonStyle = {
  ...buttonBaseStyle,
  border: `1px solid ${color.brand}`,
  background: color.brand,
  color: color.brandText,
}

export const ghostButtonStyle = {
  ...buttonBaseStyle,
  border: '1px solid transparent',
  background: 'transparent',
  color: color.textSecondary,
}

export const linkButtonStyle = {
  border: 'none',
  background: 'transparent',
  padding: 0,
  color: color.brand,
  fontFamily: font.family,
  fontSize: 12,
  cursor: 'pointer',
  textDecoration: 'underline',
}

export const cardStyle = {
  border: `1px solid ${color.border1}`,
  borderRadius: radius.md,
  background: color.bgLayer1,
  color: color.textPrimary,
  fontFamily: font.family,
  padding: 10,
}

export const inputStyle = {
  height: 28,
  padding: '0 8px',
  borderRadius: radius.sm,
  border: `1px solid ${color.border2}`,
  background: color.bgBase,
  color: color.textPrimary,
  fontFamily: font.family,
  fontSize: 12,
  outline: 'none',
  boxSizing: 'border-box' as const,
}

export const badgeStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  height: 18,
  padding: '0 6px',
  borderRadius: 999,
  background: color.bgLayer2,
  color: color.textSecondary,
  fontFamily: font.family,
  fontSize: 11,
  lineHeight: 1,
  whiteSpace: 'nowrap' as const,
}

export const codeStyle = {
  fontFamily: font.mono,
  fontSize: 12,
  padding: '1px 4px',
  borderRadius: radius.xs,
  background: color.bgLayer2,
  color: color.textPrimary,
}