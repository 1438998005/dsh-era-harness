/**
 * Design tokens and shared CSS for the Era client UI.
 *
 * Every colour used by components goes through the `--era-*` layer (either via
 * the `color` object or the classes below). The `.era-ui` block maps `--era-*`
 * onto the host's `--dsw-*` variables so the default `host` skin follows the
 * host light/dark theme automatically; `body[data-ds-dark-theme] .era-ui`
 * overrides only the tokens that need different contrast in dark mode, and the
 * `[data-era-skin="…"] .era-ui` blocks define full palettes for the optional
 * character skins. `--dsw-*` must not appear outside this file.
 *
 * Host token names (verified against dsh 0.3.0-rc.5):
 *   primary fill: --dsw-alias-button-primary-fill
 *   primary ink:  --dsw-alias-label-primary-foreground
 *   accent:       --dsw-alias-state-business-primary
 * The host's "label-on-color" and "brand-primary" aliases are near-white in
 * dark mode, so neither is used here (they are never paired with white ink).
 */

export const color = {
  bgBase: 'var(--era-bg, var(--dsw-alias-bg-base, #ffffff))',
  bgLayer1: 'var(--era-surface, var(--dsw-alias-bg-layer-1, #f7f7f8))',
  bgLayer2: 'var(--era-surface-2, var(--dsw-alias-bg-layer-2, #efeff2))',
  bgLayer3: 'var(--era-surface-3, var(--dsw-alias-bg-layer-3, #e6e6ea))',
  textPrimary: 'var(--era-text, var(--dsw-alias-label-primary, #1c1c1e))',
  textSecondary: 'var(--era-muted, var(--dsw-alias-label-secondary, #55565a))',
  textTertiary: 'var(--era-faint, var(--dsw-alias-label-tertiary, #8a8b90))',
  dimmed: 'var(--era-dimmed, var(--dsw-alias-label-tertiary, #8a8b90))',
  border1: 'var(--era-border, var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.10)))',
  border2: 'var(--era-border-2, var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.16)))',
  border3: 'var(--era-border-3, var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.22)))',
  brand: 'var(--era-primary-bg, var(--dsw-alias-button-primary-fill, #1f1f1f))',
  brandHover: 'var(--era-primary-hover, var(--dsw-alias-button-primary-hover, #333333))',
  brandText: 'var(--era-primary-fg, var(--dsw-alias-label-primary-foreground, #ffffff))',
  accent: 'var(--era-accent, var(--dsw-alias-state-business-primary, #4f6ef7))',
  accentInk: 'var(--era-accent-ink, var(--dsw-alias-state-business-primary, #4f6ef7))',
  accentSoft: 'var(--era-accent-soft, color-mix(in srgb, var(--dsw-alias-state-business-primary, #4f6ef7) 14%, var(--dsw-alias-bg-layer-1, #ffffff)))',
  success: 'var(--era-ok, var(--dsw-alias-state-success-primary, #2f9e5f))',
  warn: 'var(--era-warn, var(--dsw-alias-state-warn-label, #b7791f))',
  error: 'var(--era-error, var(--dsw-alias-state-error-primary, #d64545))',
  mask: 'var(--era-mask, var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.35)))',
  hover: 'var(--era-hover, var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05)))',
  tagBg: 'var(--era-tag-bg, var(--dsw-alias-bg-layer-2, #efeff2))',
  tagFg: 'var(--era-tag-fg, var(--dsw-alias-label-secondary, #55565a))',
  catBasics: 'var(--era-cat-basics, var(--dsw-alias-state-business-primary, #4f6ef7))',
  catKojo: 'var(--era-cat-kojo, var(--dsw-alias-state-warn-label, #b7791f))',
  catSelf: 'var(--era-cat-self, var(--dsw-alias-state-success-primary, #2f9e5f))',
  catWorkflow: 'var(--era-cat-workflow, var(--dsw-alias-state-business-primary, #4f6ef7))',
  catFaq: 'var(--era-cat-faq, var(--dsw-alias-state-error-primary, #d64545))',
}

export const radius = {
  xs: 'var(--era-radius-xs, var(--dsw-radius-xs, 4px))',
  sm: 'var(--era-radius-sm, var(--dsw-radius-sm, 8px))',
  md: 'var(--era-radius-md, var(--dsw-radius-md, 10px))',
  lg: 'var(--era-radius-lg, var(--dsw-radius-lg, 14px))',
  panel: 'var(--era-radius-panel, var(--dsw-radius-panel, 14px))',
  xl: 'var(--era-radius-xl, var(--dsw-radius-xl, 18px))',
}

export const font = {
  family: 'var(--era-font, var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif))',
  mono: 'var(--era-mono, var(--dsw-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace))',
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
  gap: 5,
  height: 28,
  padding: '0 11px',
  borderRadius: radius.sm,
  border: `1px solid ${color.border2}`,
  background: color.bgLayer1,
  color: color.textPrimary,
  fontFamily: font.family,
  fontSize: 12,
  fontWeight: 500,
  lineHeight: 1,
  cursor: 'pointer',
  whiteSpace: 'nowrap' as const,
}

export const primaryButtonStyle = {
  ...buttonBaseStyle,
  border: '1px solid transparent',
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
  color: color.accentInk,
  fontFamily: font.family,
  fontSize: 12,
  cursor: 'pointer',
  textDecoration: 'underline',
}

export const cardStyle = {
  border: `1px solid ${color.border1}`,
  borderRadius: radius.lg,
  background: color.bgLayer1,
  color: color.textPrimary,
  fontFamily: font.family,
  padding: 12,
}

export const inputStyle = {
  height: 34,
  padding: '0 11px',
  borderRadius: radius.md,
  border: `1px solid ${color.border2}`,
  background: color.bgBase,
  color: color.textPrimary,
  fontFamily: font.family,
  fontSize: 12.5,
  outline: 'none',
  boxSizing: 'border-box' as const,
}

export const badgeStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  height: 20,
  padding: '0 8px',
  borderRadius: 999,
  background: color.tagBg,
  color: color.tagFg,
  fontFamily: font.family,
  fontSize: 11,
  lineHeight: 1,
  whiteSpace: 'nowrap' as const,
}

export const codeStyle = {
  fontFamily: font.mono,
  fontSize: 11.5,
  padding: '1px 5px',
  borderRadius: radius.xs,
  background: color.bgLayer2,
  color: color.textPrimary,
}

const STYLE_ID = 'era-harness-ui-styles'

export const ERA_CSS = `
.era-ui {
  --era-bg: var(--dsw-alias-bg-base, #ffffff);
  --era-surface: var(--dsw-alias-bg-layer-1, #f7f7f8);
  --era-surface-2: var(--dsw-alias-bg-layer-2, #efeff2);
  --era-surface-3: var(--dsw-alias-bg-layer-3, #e6e6ea);
  --era-text: var(--dsw-alias-label-primary, #1c1c1e);
  --era-muted: var(--dsw-alias-label-secondary, #55565a);
  --era-faint: color-mix(in srgb, var(--dsw-alias-label-tertiary, #8a8b90) 76%, var(--dsw-alias-label-primary, #1c1c1e));
  --era-dimmed: color-mix(in srgb, var(--dsw-alias-label-tertiary, #8a8b90) 70%, var(--dsw-alias-label-primary, #1c1c1e));
  --era-border: var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.10));
  --era-border-2: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.16));
  --era-border-3: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.22));
  --era-accent: var(--dsw-alias-state-business-primary, #4f6ef7);
  --era-accent-ink: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4f6ef7) 82%, var(--dsw-alias-label-primary, #1c1c1e));
  --era-accent-soft: color-mix(in srgb, var(--era-accent) 14%, var(--era-surface));
  --era-primary-bg: var(--dsw-alias-button-primary-fill, #1f1f1f);
  --era-primary-fg: var(--dsw-alias-label-primary-foreground, #ffffff);
  --era-primary-hover: var(--dsw-alias-button-primary-hover, #333333);
  --era-hover: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.10));
  --era-ok: color-mix(in srgb, var(--dsw-alias-state-success-primary, #2f9e5f) 58%, var(--dsw-alias-label-primary, #1c1c1e));
  --era-warn: color-mix(in srgb, var(--dsw-alias-state-warn-label, #b7791f) 58%, var(--dsw-alias-label-primary, #1c1c1e));
  --era-error: color-mix(in srgb, var(--dsw-alias-state-error-primary, #d64545) 86%, var(--dsw-alias-label-primary, #1c1c1e));
  --era-cat-basics: var(--era-accent-ink);
  --era-cat-kojo: var(--era-warn);
  --era-cat-self: var(--era-ok);
  --era-cat-workflow: var(--era-accent-ink);
  --era-cat-faq: var(--era-error);
  --era-tag-bg: var(--era-surface-2);
  --era-tag-fg: var(--era-muted);
  --era-brand-bg: var(--era-primary-bg);
  --era-brand-bg-2: color-mix(in srgb, var(--era-primary-bg) 70%, var(--era-accent));
  --era-brand-ink: var(--era-primary-fg);
  --era-brand-glow: color-mix(in srgb, var(--era-accent) 30%, transparent);
  --era-mask: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.35));
  --era-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
  --era-shadow-md: 0 10px 30px rgba(0, 0, 0, 0.12);
  --era-shadow-hover: 0 8px 22px rgba(0, 0, 0, 0.09);
  --era-shadow-subtab: 0 1px 3px rgba(0, 0, 0, 0.12);
  --era-shadow-dialog: 0 24px 70px rgba(0, 0, 0, 0.35);
  --era-radius-xs: var(--dsw-radius-xs, 4px);
  --era-radius-sm: var(--dsw-radius-sm, 8px);
  --era-radius-md: var(--dsw-radius-md, 10px);
  --era-radius-lg: var(--dsw-radius-lg, 14px);
  --era-radius-panel: var(--dsw-radius-panel, 14px);
  --era-radius-xl: var(--dsw-radius-xl, 18px);
  --era-font: var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif);
  --era-mono: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  color: var(--era-text);
  font-family: var(--era-font);
  color-scheme: inherit;
}
body[data-ds-dark-theme] .era-ui {
  --era-faint: var(--dsw-alias-label-tertiary, #9b9ca1);
  --era-dimmed: color-mix(in srgb, var(--dsw-alias-label-tertiary, #9b9ca1) 72%, var(--dsw-alias-label-primary, #f9fafb));
  --era-accent-ink: var(--dsw-alias-state-business-primary, #7aaaff);
  --era-ok: var(--dsw-alias-state-success-primary, #22c55e);
  --era-warn: var(--dsw-alias-state-warn-label, #dd8629);
  --era-error: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f25a5a) 86%, var(--dsw-alias-label-primary, #f9fafb));
  --era-hover: var(--dsw-alias-interactive-bg-hover, rgba(255, 255, 255, 0.08));
  --era-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.24);
  --era-shadow-md: 0 10px 30px rgba(0, 0, 0, 0.45);
  --era-shadow-hover: 0 8px 22px rgba(0, 0, 0, 0.35);
  --era-shadow-subtab: 0 1px 3px rgba(0, 0, 0, 0.4);
  --era-shadow-dialog: 0 24px 70px rgba(0, 0, 0, 0.55);
}
:root[data-era-skin="reimu-night"] .era-ui:not([data-era-skin="host"]),
body[data-era-skin="reimu-night"] .era-ui:not([data-era-skin="host"]) {
  color-scheme: dark;
  --era-bg: #1B1116;
  --era-surface: #251820;
  --era-surface-2: #30202A;
  --era-surface-3: #3B2833;
  --era-text: #F7ECEF;
  --era-muted: #C9B3BB;
  --era-faint: #AD949E;
  --era-dimmed: var(--era-faint);
  --era-border: rgba(247, 236, 239, 0.08);
  --era-border-2: rgba(247, 236, 239, 0.14);
  --era-border-3: rgba(247, 236, 239, 0.22);
  --era-accent: #D12B3D;
  --era-accent-ink: #FF9AA5;
  --era-accent-soft: color-mix(in srgb, #D12B3D 14%, #251820);
  --era-primary-bg: #C22133;
  --era-primary-fg: #FFFFFF;
  --era-primary-hover: #A31829;
  --era-hover: rgba(247, 236, 239, 0.07);
  --era-ok: #7FD6A4;
  --era-warn: #F5C26B;
  --era-error: #FF9AA5;
  --era-cat-basics: #FF9AA5;
  --era-cat-kojo: #F5C26B;
  --era-cat-self: #7FD6A4;
  --era-cat-workflow: #A9B8FF;
  --era-cat-faq: #FF9AA5;
  --era-tag-bg: #33202A;
  --era-tag-fg: #D8C2CA;
  --era-brand-bg: #D12B3D;
  --era-brand-bg-2: #8E1B28;
  --era-brand-ink: #FFFFFF;
  --era-brand-glow: rgba(209, 43, 61, 0.38);
  --era-mask: rgba(8, 3, 6, 0.62);
  --era-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.35);
  --era-shadow-md: 0 10px 30px rgba(0, 0, 0, 0.55);
  --era-shadow-hover: 0 8px 22px rgba(0, 0, 0, 0.45);
  --era-shadow-subtab: 0 1px 3px rgba(0, 0, 0, 0.45);
  --era-shadow-dialog: 0 24px 70px rgba(0, 0, 0, 0.65);
}
:root[data-era-skin="reimu-day"] .era-ui:not([data-era-skin="host"]),
body[data-era-skin="reimu-day"] .era-ui:not([data-era-skin="host"]) {
  color-scheme: light;
  --era-bg: #FDF5F7;
  --era-surface: #FFFFFF;
  --era-surface-2: #F7E9EE;
  --era-surface-3: #F0DCE4;
  --era-text: #241A1E;
  --era-muted: #5E4A52;
  --era-faint: #6F5963;
  --era-dimmed: var(--era-faint);
  --era-border: rgba(36, 26, 30, 0.08);
  --era-border-2: rgba(36, 26, 30, 0.14);
  --era-border-3: rgba(36, 26, 30, 0.22);
  --era-accent: #C22133;
  --era-accent-ink: #A31829;
  --era-accent-soft: color-mix(in srgb, #C22133 14%, #FFFFFF);
  --era-primary-bg: #C22133;
  --era-primary-fg: #FFFFFF;
  --era-primary-hover: #A31829;
  --era-hover: rgba(36, 26, 30, 0.06);
  --era-ok: #1B6E45;
  --era-warn: #8A5300;
  --era-error: #B3261E;
  --era-cat-basics: #A31829;
  --era-cat-kojo: #8A5300;
  --era-cat-self: #1B6E45;
  --era-cat-workflow: #2F5BD3;
  --era-cat-faq: #B3261E;
  --era-tag-bg: #F7E9EE;
  --era-tag-fg: #6A4A56;
  --era-brand-bg: #C22133;
  --era-brand-bg-2: #7E1220;
  --era-brand-ink: #FFFFFF;
  --era-brand-glow: rgba(194, 33, 51, 0.28);
  --era-mask: rgba(36, 26, 30, 0.32);
  --era-shadow-sm: 0 1px 2px rgba(60, 20, 30, 0.06);
  --era-shadow-md: 0 10px 30px rgba(60, 20, 30, 0.14);
  --era-shadow-hover: 0 8px 22px rgba(60, 20, 30, 0.12);
  --era-shadow-subtab: 0 1px 3px rgba(60, 20, 30, 0.12);
  --era-shadow-dialog: 0 24px 70px rgba(60, 20, 30, 0.22);
}
:root[data-era-skin="marisa-night"] .era-ui:not([data-era-skin="host"]),
body[data-era-skin="marisa-night"] .era-ui:not([data-era-skin="host"]) {
  color-scheme: dark;
  --era-bg: #101218;
  --era-surface: #181B24;
  --era-surface-2: #212532;
  --era-surface-3: #2B3040;
  --era-text: #F2F0E8;
  --era-muted: #C4C0B4;
  --era-faint: #A29D91;
  --era-dimmed: var(--era-faint);
  --era-border: rgba(242, 240, 232, 0.08);
  --era-border-2: rgba(242, 240, 232, 0.14);
  --era-border-3: rgba(242, 240, 232, 0.22);
  --era-accent: #F0C44D;
  --era-accent-ink: #F0C44D;
  --era-accent-soft: color-mix(in srgb, #F0C44D 14%, #181B24);
  --era-primary-bg: #F0C44D;
  --era-primary-fg: #1F1B10;
  --era-primary-hover: #F7D36B;
  --era-hover: rgba(242, 240, 232, 0.07);
  --era-ok: #7FD6A4;
  --era-warn: #F0C44D;
  --era-error: #FF8E8E;
  --era-cat-basics: #F0C44D;
  --era-cat-kojo: #F5A65B;
  --era-cat-self: #7FD6A4;
  --era-cat-workflow: #8FB4FF;
  --era-cat-faq: #FF8E8E;
  --era-tag-bg: #252A38;
  --era-tag-fg: #C4C0B4;
  --era-brand-bg: #F0C44D;
  --era-brand-bg-2: #D9A21F;
  --era-brand-ink: #1F1B10;
  --era-brand-glow: rgba(240, 196, 77, 0.32);
  --era-mask: rgba(4, 6, 12, 0.62);
  --era-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.35);
  --era-shadow-md: 0 10px 30px rgba(0, 0, 0, 0.55);
  --era-shadow-hover: 0 8px 22px rgba(0, 0, 0, 0.45);
  --era-shadow-subtab: 0 1px 3px rgba(0, 0, 0, 0.45);
  --era-shadow-dialog: 0 24px 70px rgba(0, 0, 0, 0.65);
}
.era-ui, .era-ui *, .era-ui *::before, .era-ui *::after { box-sizing: border-box; }
.era-ui button, .era-ui input { font-family: inherit; }
.era-ui button { -webkit-tap-highlight-color: transparent; }
.era-ui :focus-visible { outline: 2px solid var(--era-accent); outline-offset: 2px; }
.era-ui h1, .era-ui h2, .era-ui h3, .era-ui h4 { letter-spacing: -0.01em; }
.era-ui p { margin: 0; }

.era-scroll { scrollbar-width: thin; scrollbar-color: var(--era-border-3, rgba(127, 127, 127, 0.35)) transparent; }
.era-scroll::-webkit-scrollbar { width: 7px; height: 7px; }
.era-scroll::-webkit-scrollbar-thumb { background: var(--era-border-3, rgba(127, 127, 127, 0.35)); border-radius: 99px; }
.era-scroll::-webkit-scrollbar-track { background: transparent; }

.era-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--era-radius-sm);
  border: 1px solid var(--era-border-2);
  background: var(--era-surface);
  color: var(--era-text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, transform 0.12s ease;
}
.era-btn:hover:not(:disabled) { background: var(--era-hover); border-color: var(--era-border-3); }
.era-btn:active:not(:disabled) { transform: translateY(0.5px); }
.era-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.era-btn[data-variant="primary"] {
  background: var(--era-primary-bg);
  color: var(--era-primary-fg);
  border-color: transparent;
  font-weight: 600;
  box-shadow: var(--era-shadow-sm);
}
.era-btn[data-variant="primary"]:hover:not(:disabled) {
  background: var(--era-primary-hover);
  border-color: transparent;
}
.era-btn[data-variant="ghost"] { background: transparent; border-color: transparent; color: var(--era-muted); }
.era-btn[data-variant="ghost"]:hover:not(:disabled) { background: var(--era-hover); color: var(--era-text); border-color: transparent; }
.era-btn[data-variant="soft"] { background: var(--era-accent-soft); border-color: transparent; color: var(--era-accent-ink); font-weight: 600; }
.era-btn[data-variant="soft"]:hover:not(:disabled) { background: color-mix(in srgb, var(--era-accent) 22%, var(--era-surface)); border-color: transparent; }
.era-btn[data-variant="link"] { height: auto; padding: 0; border: none; background: transparent; color: var(--era-accent-ink); text-decoration: underline; text-underline-offset: 2px; }

.era-pill {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--era-border);
  background: color-mix(in srgb, var(--era-surface) 86%, transparent);
  color: var(--era-muted);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, transform 0.12s ease;
}
.era-pill:hover { color: var(--era-text); border-color: var(--era-border-3); background: var(--era-hover); }
.era-pill:active { transform: translateY(0.5px); }
.era-pill[data-tone="accent"] { background: var(--era-accent-soft); border-color: transparent; color: var(--era-accent-ink); font-weight: 600; }
.era-pill[data-tone="accent"]:hover { background: color-mix(in srgb, var(--era-accent) 22%, var(--era-surface)); color: var(--era-accent-ink); }

.era-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--era-tag-bg);
  color: var(--era-tag-fg);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}
.era-badge[data-tone="accent"] { background: var(--era-accent-soft); color: var(--era-accent-ink); }
.era-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--era-border);
  background: transparent;
  color: var(--era-muted);
  font-size: 11.5px;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.era-chip:hover { color: var(--era-text); border-color: var(--era-border-3); background: var(--era-hover); }
.era-chip[data-active="true"] { background: var(--era-accent-soft); border-color: transparent; color: var(--era-accent-ink); font-weight: 600; }
.era-chip .era-chip-count { color: var(--era-faint); font-size: 10.5px; font-weight: 400; }
.era-chip[data-active="true"] .era-chip-count { color: inherit; }

.era-card {
  border: 1px solid var(--era-border);
  border-radius: var(--era-radius-lg);
  background: var(--era-surface);
  color: var(--era-text);
  box-shadow: var(--era-shadow-sm);
}
.era-card-interactive {
  appearance: none;
  display: block;
  width: 100%;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease, background-color 0.16s ease;
}
.era-card-interactive:hover {
  border-color: color-mix(in srgb, var(--era-accent) 42%, var(--era-border-3));
  box-shadow: var(--era-shadow-hover);
  transform: translateY(-1px);
}
.era-card-interactive:active { transform: translateY(0); }

.era-input {
  width: 100%;
  height: 34px;
  padding: 0 11px;
  border-radius: var(--era-radius-md);
  border: 1px solid var(--era-border-2);
  background: var(--era-bg);
  color: var(--era-text);
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.era-input::placeholder { color: var(--era-faint); }
.era-input:focus { border-color: var(--era-accent); box-shadow: 0 0 0 3px var(--era-accent-soft); }

.era-workspace { position: relative; container-type: inline-size; display: flex; flex-direction: column; height: 100%; min-height: 0; width: 100%; background: var(--era-bg); color: var(--era-text); overflow: hidden; }
.era-workspace-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px 10px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--era-surface) 72%, transparent), transparent);
}
.era-brand-mark {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--era-brand-bg), var(--era-brand-bg-2));
  color: var(--era-brand-ink);
  box-shadow: 0 4px 12px var(--era-brand-glow);
}
.era-status-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 14px 8px;
  border-bottom: 1px solid var(--era-border);
  font-size: 11px;
  color: var(--era-muted);
}
.era-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--era-surface-2) 78%, transparent);
  white-space: nowrap;
}
.era-status-chip strong { color: var(--era-text); font-weight: 600; }
.era-status-chip[data-tone="accent"] { background: var(--era-accent-soft); color: var(--era-accent-ink); }
.era-status-chip[data-tone="accent"] strong { color: var(--era-accent-ink); }
.era-status-dot { width: 6px; height: 6px; border-radius: 999px; background: var(--era-accent); flex: none; }

.era-workspace-body { display: flex; flex: 1; min-height: 0; }
.era-workspace-nav {
  flex: 0 0 186px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 8px 10px 10px;
  border-right: 1px solid var(--era-border);
  background: color-mix(in srgb, var(--era-surface) 55%, transparent);
  overflow-y: auto;
}
.era-nav-label { padding: 4px 8px 5px; font-size: 10px; font-weight: 600; letter-spacing: 0.08em; color: var(--era-faint); text-transform: uppercase; }
.era-nav-item {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 8px;
  border-radius: var(--era-radius-md);
  border: 1px solid transparent;
  background: transparent;
  color: var(--era-muted);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.era-nav-item:hover { background: var(--era-hover); color: var(--era-text); }
.era-nav-item[data-active="true"] {
  background: var(--era-surface);
  border-color: var(--era-border);
  color: var(--era-text);
  box-shadow: var(--era-shadow-sm);
}
.era-nav-icon { display: grid; place-items: center; width: 26px; height: 26px; flex: none; border-radius: 8px; background: color-mix(in srgb, var(--era-surface-2) 80%, transparent); color: var(--era-faint); transition: background-color 0.15s ease, color 0.15s ease; }
.era-nav-item:hover .era-nav-icon { color: var(--era-muted); }
.era-nav-item[data-active="true"] .era-nav-icon { background: var(--era-accent-soft); color: var(--era-accent-ink); }
.era-nav-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
.era-nav-title { font-size: 12.5px; font-weight: 500; line-height: 1.35; }
.era-nav-item[data-active="true"] .era-nav-title { font-weight: 600; }
.era-nav-sub { font-size: 10px; color: var(--era-faint); line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.era-nav-note { margin-top: auto; padding: 9px 10px; border-radius: var(--era-radius-md); border: 1px dashed var(--era-border-2); color: var(--era-faint); font-size: 10.5px; line-height: 1.55; }

.era-workspace-content { position: relative; flex: 1 1 300px; min-width: 0; min-height: 0; overflow-y: auto; padding: 16px 16px 22px; display: flex; flex-direction: column; gap: 12px; }
.era-workspace-content > * { flex-shrink: 0; }

.era-hero {
  position: relative;
  overflow: hidden;
  padding: 18px;
  border-radius: var(--era-radius-xl);
  border: 1px solid color-mix(in srgb, var(--era-accent) 24%, var(--era-border));
  background:
    radial-gradient(120% 160% at 100% 0%, color-mix(in srgb, var(--era-accent) 20%, transparent), transparent 55%),
    linear-gradient(135deg, color-mix(in srgb, var(--era-surface) 92%, transparent), color-mix(in srgb, var(--era-surface-2) 55%, transparent));
  box-shadow: var(--era-shadow-sm);
}
.era-hero::after {
  content: "";
  position: absolute;
  right: -42px;
  bottom: -56px;
  width: 170px;
  height: 170px;
  border-radius: 999px;
  border: 28px solid color-mix(in srgb, var(--era-accent) 10%, transparent);
  pointer-events: none;
}
.era-hero-title { max-width: 520px; font-size: 21px; line-height: 1.32; font-weight: 700; letter-spacing: -0.02em; }
.era-hero-desc { max-width: 500px; margin-top: 8px; color: var(--era-muted); font-size: 12.5px; line-height: 1.7; }

.era-stat-tile { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: var(--era-radius-md); border: 1px solid var(--era-border); background: color-mix(in srgb, var(--era-surface) 80%, transparent); }
.era-stat-value { font-size: 18px; font-weight: 700; line-height: 1.25; letter-spacing: -0.02em; color: var(--era-text); }
.era-stat-label { font-size: 10.5px; color: var(--era-faint); }

.era-module-icon { display: grid; place-items: center; width: 34px; height: 34px; flex: none; border-radius: 10px; background: var(--era-accent-soft); color: var(--era-accent-ink); }
.era-section-title { font-size: 12px; font-weight: 600; color: var(--era-muted); letter-spacing: 0.02em; }

.era-steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
.era-step-card { position: relative; padding: 11px 12px; border-radius: var(--era-radius-md); border: 1px solid var(--era-border); background: color-mix(in srgb, var(--era-surface) 82%, transparent); }
.era-step-num { display: inline-grid; place-items: center; width: 20px; height: 20px; margin-bottom: 7px; border-radius: 999px; background: var(--era-accent-soft); color: var(--era-accent-ink); font-size: 10.5px; font-weight: 700; }

.era-action-card { display: flex; flex-direction: column; gap: 8px; padding: 13px; }
.era-action-title { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 600; }
.era-action-desc { flex: 1; color: var(--era-muted); font-size: 11.5px; line-height: 1.65; }
.era-action-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }

.era-subtabs { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: 12px; background: var(--era-surface-2); border: 1px solid var(--era-border); width: fit-content; max-width: 100%; }
.era-subtab { appearance: none; display: inline-flex; align-items: center; gap: 5px; height: 27px; padding: 0 10px; border: none; border-radius: 9px; background: transparent; color: var(--era-muted); font-size: 11.5px; font-weight: 500; cursor: pointer; transition: background-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease; }
.era-subtab:hover { color: var(--era-text); }
.era-subtab[data-active="true"] { background: var(--era-bg); color: var(--era-text); font-weight: 600; box-shadow: var(--era-shadow-subtab); }
.era-subtab-count { color: var(--era-faint); font-size: 10px; font-weight: 400; }
.era-subtab[data-active="true"] .era-subtab-count { color: var(--era-accent-ink); }

.era-prose { padding: 14px 15px; border-radius: var(--era-radius-lg); border: 1px solid var(--era-border); background: color-mix(in srgb, var(--era-surface) 72%, transparent); }
.era-code-block { margin: 0; padding: 10px 12px; border-radius: var(--era-radius-md); border: 1px solid var(--era-border); background: var(--era-bg); color: var(--era-text); font-family: var(--era-mono); font-size: 11.5px; line-height: 1.65; overflow-x: auto; white-space: pre-wrap; overflow-wrap: anywhere; }

.era-skin-wrap { position: relative; display: inline-flex; flex: none; }
.era-skin-trigger { gap: 6px; height: 26px; padding: 0 8px 0 7px; font-size: 11px; }
.era-skin-trigger-label { font-size: 11px; line-height: 1; }
.era-skin-caret { opacity: 0.6; font-size: 9px; line-height: 1; }
.era-skin-swatch {
  width: 14px;
  height: 14px;
  flex: none;
  display: inline-grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--era-border-3);
  box-sizing: border-box;
}
.era-skin-swatch-dot { width: 5px; height: 5px; border-radius: 999px; }
.era-skin-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  min-width: 188px;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-radius: var(--era-radius-md);
  border: 1px solid var(--era-border-2);
  background: var(--era-surface);
  box-shadow: var(--era-shadow-md);
}
.era-skin-option {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: var(--era-radius-sm);
  background: transparent;
  color: var(--era-text);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition: background-color 0.15s ease;
}
.era-skin-option:hover { background: var(--era-hover); }
.era-skin-option[data-active="true"] { background: var(--era-accent-soft); }
.era-skin-option-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.era-skin-option-label { font-size: 12px; font-weight: 600; line-height: 1.3; }
.era-skin-option-hint { font-size: 10.5px; color: var(--era-faint); line-height: 1.3; }
.era-skin-option[data-active="true"] .era-skin-option-hint { color: var(--era-muted); }
.era-skin-option-check { margin-left: auto; color: var(--era-accent-ink); font-size: 11px; line-height: 1; }

.era-toast-floating {
  position: absolute;
  left: 50%;
  bottom: 14px;
  z-index: 30;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100% - 32px);
  padding: 8px 9px 8px 12px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--era-accent) 26%, var(--era-border-2));
  background: var(--era-surface);
  color: var(--era-text);
  box-shadow: var(--era-shadow-md);
  font-size: 12px;
  line-height: 1.45;
  animation: era-toast-in 0.18s ease-out;
}
.era-toast-dot { width: 7px; height: 7px; flex: none; border-radius: 999px; background: var(--era-accent); box-shadow: 0 0 0 3px var(--era-accent-soft); }
.era-toast-close { appearance: none; display: grid; place-items: center; width: 20px; height: 20px; flex: none; padding: 0; border: none; border-radius: 6px; background: transparent; color: var(--era-faint); font-size: 14px; line-height: 1; cursor: pointer; }
.era-toast-close:hover { background: var(--era-hover); color: var(--era-text); }
@keyframes era-toast-in { from { opacity: 0; transform: translate(-50%, 6px); } to { opacity: 1; transform: translate(-50%, 0); } }

.era-onboarding-dialog { animation: era-dialog-in 0.2s ease-out; }
@keyframes era-dialog-in { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
.era-onboarding-step { animation: era-step-in 0.16s ease-out; }
@keyframes era-step-in { from { opacity: 0; transform: translateX(5px); } to { opacity: 1; transform: translateX(0); } }
.era-onboarding-choice { transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease; }
.era-onboarding-choice:hover { border-color: color-mix(in srgb, var(--era-accent) 45%, var(--era-border-2)); }
.era-onboarding-skin-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 1 1 100%; padding-bottom: 2px; }
.era-onboarding-skin-label { font-size: 11px; color: var(--era-faint); margin-right: 2px; }

.era-hero-options { display: inline-flex; align-items: center; gap: 5px; min-width: 0; flex-wrap: nowrap; }
.era-hero-sep { width: 1px; height: 16px; background: var(--era-border-2); flex: none; margin: 0 1px; }
@container (max-width: 560px) {
  .era-workspace-body { flex-direction: column; }
  .era-workspace-nav { flex: none; flex-direction: row; align-items: center; gap: 4px; padding: 7px 10px; border-right: none; border-bottom: 1px solid var(--era-border); overflow-x: auto; overflow-y: hidden; }
  .era-nav-label, .era-nav-note, .era-nav-sub { display: none; }
  .era-nav-item { width: auto; padding: 5px 8px; white-space: nowrap; flex: none; }
  .era-nav-icon { width: 22px; height: 22px; }
  .era-workspace-content { padding: 12px 12px 18px; gap: 10px; }
  .era-status-strip { padding: 6px 12px 8px; }
  .era-workspace-head { padding: 10px 12px 8px; }
  .era-skin-trigger { padding: 0 7px; }
  .era-skin-trigger-label { display: none; }
}
@media (max-width: 720px) {
  .era-workspace-body { flex-direction: column; }
  .era-workspace-nav { flex: none; flex-direction: row; align-items: center; gap: 4px; padding: 7px 10px; border-right: none; border-bottom: 1px solid var(--era-border); overflow-x: auto; }
  .era-nav-label, .era-nav-note, .era-nav-sub { display: none; }
  .era-nav-item { width: auto; padding: 5px 8px; white-space: nowrap; }
  .era-nav-icon { width: 22px; height: 22px; }
  .era-workspace-content { padding: 12px 12px 18px; }
  .era-skin-trigger-label { display: none; }
}
`

/** Inject the shared stylesheet once per document (no-op outside a browser). */
export function ensureEraStyles(): void {
  if (typeof document === 'undefined') return
  try {
    if (document.getElementById(STYLE_ID) !== null) return
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = ERA_CSS
    document.head.appendChild(style)
  } catch {
    // Styling is best-effort; inline layout styles still work without injection.
  }
}
