import { THEME_COLORS } from './theme'

/**
 * The theme metas (SiteHeadContent renders them itself: the router's head
 * keeps one meta per name, and theme-color needs one per scheme): both
 * schemes supported (`color-scheme`: the browser can paint its canvas and
 * controls dark before the CSS arrives), and the browser UI colour per OS
 * scheme. An explicit Light or Dark choice rewrites the theme-color contents
 * after hydration (syncThemeColor).
 */
export function themeMeta(): { name: string; content: string; media?: string }[] {
  return [
    { name: 'color-scheme', content: 'light dark' },
    { name: 'theme-color', media: '(prefers-color-scheme: light)', content: THEME_COLORS.light },
    { name: 'theme-color', media: '(prefers-color-scheme: dark)', content: THEME_COLORS.dark },
  ]
}
