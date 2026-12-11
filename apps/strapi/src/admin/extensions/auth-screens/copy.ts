/**
 * Words and logic of the admin's sign-in screens that Strapi's own
 * translations cannot carry: the eyebrow above each page's heading, the
 * brand panel, the "or" divider before the SSO button. Pure (no DOM), so
 * copy.test.ts covers it.
 *
 * The headings, subtitles and button labels Strapi renders itself are
 * translation ids in ../../app.tsx (`config.translations`).
 */

/** Strapi's unauthenticated screens (`/admin/auth/:authType`, see @strapi/admin's AUTH_TYPES). */
export const AUTH_SCREENS = [
  'login',
  'register',
  'register-admin',
  'forgot-password',
  'forgot-password-success',
  'reset-password',
  'oops',
  'providers',
] as const;
export type AuthScreen = (typeof AUTH_SCREENS)[number];

/**
 * The auth screen at `pathname`, or null. Not anchored at the start: a proxy
 * may serve Strapi under a prefix (`/strapi/admin/auth/login`, README).
 */
export function authScreenOf(pathname: string): AuthScreen | null {
  const match = /\/admin\/auth\/([^/]+)\/?$/.exec(pathname);
  const screen = match?.[1];
  return screen && (AUTH_SCREENS as readonly string[]).includes(screen) ? (screen as AuthScreen) : null;
}

export type AuthCopy = {
  /** Small uppercase line above each screen's h1. */
  eyebrow: Record<AuthScreen, string>;
  /** Brand panel: `tagline` then the highlighted end of it, in vermilion. */
  tagline: string;
  highlight: string;
  text: string;
  /** Divider between the password form and the SSO button. */
  orContinue: string;
};

export const AUTH_COPY = {
  en: {
    eyebrow: {
      login: 'Welcome back',
      register: 'Join the team',
      'register-admin': 'First setup',
      'forgot-password': 'Account recovery',
      'forgot-password-success': 'Account recovery',
      'reset-password': 'Account recovery',
      oops: 'Account',
      providers: 'Welcome back',
    },
    tagline: 'Good work starts with a',
    highlight: 'warm welcome.',
    text: 'Pages, articles and events for the whole site, in one place. Sign in and pick up right where you left off.',
    orContinue: 'or continue with',
  },
  fr: {
    eyebrow: {
      login: 'Bon retour',
      register: 'Rejoindre l’équipe',
      'register-admin': 'Première configuration',
      'forgot-password': 'Récupération du compte',
      'forgot-password-success': 'Récupération du compte',
      'reset-password': 'Récupération du compte',
      oops: 'Compte',
      providers: 'Bon retour',
    },
    tagline: 'Le bon travail commence par un',
    highlight: 'accueil chaleureux.',
    text: 'Les pages, articles et événements de tout le site, au même endroit. Connectez-vous et reprenez là où vous en étiez.',
    orContinue: 'ou continuer avec',
  },
} satisfies Record<string, AuthCopy>;

/** The copy for the admin's interface language (`<html lang>`, e.g. `fr`, `fr-FR`), English otherwise. */
export function authCopyFor(lang: string | null | undefined): AuthCopy {
  const base = (lang ?? '').toLowerCase().split('-')[0];
  return base in AUTH_COPY ? AUTH_COPY[base as keyof typeof AUTH_COPY] : AUTH_COPY.en;
}

/**
 * Whether a CSS colour (`rgb(r, g, b)` / `rgba(...)`, as getComputedStyle
 * gives it) is dark: how the screens know Strapi's theme. Strapi paints the
 * body in the theme's neutral100 and exposes no other signal (no class or
 * attribute; the setting may be "system").
 */
export function isDarkColor(color: string): boolean | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(color);
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) === 0) return null; // transparent: not painted yet
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
    const c = Number(v) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.2;
}
