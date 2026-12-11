/**
 * The sign-in screens' colours, as CSS custom properties on <html>
 * (`--acme-auth-*`, read by auth-screens.css). Everything but the brand
 * panel comes from the admin theme (../../theme.ts), so a rebrand edits that
 * file only; the panel is the site's ink navy band (`--secondary` in
 * apps/client/src/styles.css), which the admin theme has no slot for.
 */
/** The Design System colours this reads (a theme's `colors`, ../../theme.ts). */
export type Colors = Record<
  | 'neutral0' | 'neutral100' | 'neutral200' | 'neutral600' | 'neutral800'
  | 'primary600' | 'buttonPrimary500' | 'buttonPrimary600' | 'buttonNeutral0',
  string
>;

const PANEL = {
  light: {
    bg: '#1d253f', // oklch(0.27 0.05 270), --secondary
    fg: '#f9f4ee', // oklch(0.97 0.01 80), --secondary-foreground
    highlight: '#f6623d', // oklch(0.68 0.19 35), the dark theme's vermilion: 5:1 on the navy (the site's 0.555 would be 2.8:1)
  },
  dark: {
    bg: '#262d42', // oklch(0.3 0.04 270), dark --secondary
    fg: '#f5f1ea', // oklch(0.96 0.01 80), dark --secondary-foreground
    highlight: '#f6623d', // oklch(0.68 0.19 35), dark --primary
  },
};

export type Mode = 'light' | 'dark';

export function authTokens(mode: Mode, c: Colors): Record<string, string> {
  const panel = PANEL[mode];
  return {
    '--acme-auth-bg': c.neutral100,
    '--acme-auth-card': c.neutral0,
    '--acme-auth-ink': c.neutral800,
    '--acme-auth-muted': c.neutral600,
    '--acme-auth-border': c.neutral200,
    '--acme-auth-primary': c.primary600,
    '--acme-auth-primary-hover': c.buttonPrimary500,
    '--acme-auth-on-primary': c.buttonNeutral0,
    '--acme-auth-button': c.buttonPrimary600,
    '--acme-auth-mark': mode === 'light' ? c.primary600 : c.buttonPrimary600,
    '--acme-auth-panel-bg': panel.bg,
    '--acme-auth-panel-fg': panel.fg,
    '--acme-auth-panel-highlight': panel.highlight,
  };
}

/** WCAG 2 contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
