/**
 * The admin's sign-in screens (login, first admin, invitation, forgot and
 * reset password, the SSO button) in the site's sign-in design: a split
 * layout with the form on the left and the ink-navy brand panel on the right
 * (apps/client/src/routes/auth/route.tsx), the site's wordmark, type, fields
 * and pill buttons.
 *
 * Strapi 5 cannot replace these pages: `/auth/:authType` is one of the
 * admin's immutable routes (no `addRoute` override, no injection zone), and
 * `config.auth.logo` plus translations are all it offers. So, without
 * patching @strapi/admin, this module
 * - adds `data-acme-auth="<screen>"` and the colour tokens to <html> while an
 *   auth screen shows, and tags Strapi's own elements (header, card, intro,
 *   h1) with data attributes found by structure, not by generated class names;
 * - renders the wordmark and the brand panel next to the app root, outside
 *   React's tree (aria-hidden, decoration only);
 * - styles all of it from auth-screens.css, scoped to `html[data-acme-auth]`.
 * If a Strapi upgrade changes the screens' markup, they fall back to
 * Strapi's own layout in the admin theme, still fully working; the admin
 * login e2e spec (apps/e2e/tests/admin-login.spec.ts) catches it.
 */
import { authCopyFor, authScreenOf, isDarkColor, type AuthCopy, type AuthScreen } from './copy';
import { authTokens, type Colors, type Mode } from './tokens';
import wordmark from './wordmark.svg?raw';
import './auth-screens.css';

type Options = {
  /** The brand name, in the panel's top line. */
  brand: string;
  /** The admin theme (../../theme.ts): the screens' colours come from it. */
  theme: Record<Mode, { colors: Colors }>;
};

const ATTR = {
  screen: 'data-acme-auth',
  mode: 'data-acme-auth-mode',
  layout: 'data-acme-auth-layout',
  header: 'data-acme-auth-header',
  card: 'data-acme-auth-card',
  intro: 'data-acme-auth-intro',
  after: 'data-acme-auth-after',
  eyebrow: 'data-acme-eyebrow',
  or: 'data-acme-or',
} as const;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

function buildChrome(brand: string, copy: AuthCopy): Node[] {
  const logo = el('div', { 'data-acme-auth-brand': '', 'aria-hidden': 'true' });
  logo.innerHTML = wordmark;

  const panel = el(
    'aside',
    { 'data-acme-auth-panel': '', 'aria-hidden': 'true' },
    el('div', { 'data-acme-auth-panel-dots': '' }),
    el('div', { 'data-acme-auth-panel-sun': '' }),
    el('div', { 'data-acme-auth-panel-ring': '1' }),
    el('div', { 'data-acme-auth-panel-ring': '2' }),
    el('p', { 'data-acme-auth-panel-brand': '' }, el('span', {}), brand),
    el(
      'div',
      { 'data-acme-auth-panel-copy': '' },
      el('p', { 'data-acme-auth-panel-tagline': '' }, `${copy.tagline} `, el('span', {}, copy.highlight)),
      el('p', { 'data-acme-auth-panel-text': '' }, copy.text),
    ),
  );
  return [logo, panel];
}

/** Tags Strapi's auth layout by structure: header, the card (logo + h1 + form), what follows it. */
function tagStrapiLayout(app: HTMLElement, screen: AuthScreen, copy: AuthCopy) {
  const header = app.querySelector('header');
  const layout = header?.parentElement;
  if (!header || !layout) return;
  header.setAttribute(ATTR.header, '');
  layout.setAttribute(ATTR.layout, '');

  const h1 = layout.querySelector('h1');
  if (h1 && h1.getAttribute(ATTR.eyebrow) !== copy.eyebrow[screen]) h1.setAttribute(ATTR.eyebrow, copy.eyebrow[screen]);

  // Each screen's card starts with Strapi's logo (config.auth.logo) in a column with the h1.
  const intro = layout.querySelector('img')?.parentElement ?? h1?.parentElement;
  const card = intro?.parentElement;
  if (intro && card && card !== layout) {
    intro.setAttribute(ATTR.intro, '');
    card.setAttribute(ATTR.card, '');
    card.nextElementSibling?.setAttribute(ATTR.after, '');
  }

  // Strapi gives its password fields `autocomplete="password"`, not a valid token
  // (axe autocomplete-valid, WCAG 1.3.5): password managers need current/new-password.
  const token = screen === 'login' ? 'current-password' : 'new-password';
  layout.querySelectorAll('input[type="password"][autocomplete="password"]').forEach((input) => input.setAttribute('autocomplete', token));

  // The oidc-sso plugin appends its button to the login form.
  const form = layout.querySelector('form');
  if (form && form.getAttribute(ATTR.or) !== copy.orContinue) form.setAttribute(ATTR.or, copy.orContinue);
}

export function installAuthScreens({ brand, theme }: Options) {
  const root = document.documentElement;
  let chrome: Node[] = [];
  let chromeLang: string | null = null;
  let scheduled = false;

  const teardown = () => {
    if (!root.hasAttribute(ATTR.screen)) return;
    root.removeAttribute(ATTR.screen);
    root.removeAttribute(ATTR.mode);
    for (const name of Object.keys(authTokens('light', theme.light.colors))) root.style.removeProperty(name);
    chrome.forEach((node) => node.parentNode?.removeChild(node));
    chrome = [];
    chromeLang = null;
  };

  const sync = () => {
    scheduled = false;
    const screen = authScreenOf(window.location.pathname);
    const app = document.getElementById('strapi');
    if (!screen || !app) return teardown();

    if (root.getAttribute(ATTR.screen) !== screen) root.setAttribute(ATTR.screen, screen);

    // Strapi paints the body in its theme's neutral100: the only sign of light or dark.
    const painted = isDarkColor(getComputedStyle(document.body).backgroundColor);
    const mode: Mode = (painted ?? window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    if (root.getAttribute(ATTR.mode) !== mode) {
      root.setAttribute(ATTR.mode, mode);
      for (const [name, value] of Object.entries(authTokens(mode, theme[mode].colors))) root.style.setProperty(name, value);
    }

    const lang = root.lang || 'en';
    const copy = authCopyFor(lang);
    if (chromeLang !== lang || !chrome.every((node) => node.isConnected)) {
      chrome.forEach((node) => node.parentNode?.removeChild(node));
      chrome = buildChrome(brand, copy);
      document.body.append(...chrome);
      chromeLang = lang;
    }
    tagStrapiLayout(app, screen, copy);
  };

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(sync);
  };

  // Route changes, Strapi rendering a screen, the oidc-sso button arriving.
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  // The interface language (Strapi sets <html lang>).
  new MutationObserver(schedule).observe(root, { attributes: true, attributeFilter: ['lang'] });
  // The theme: "system" follows the OS; the body colour changes a frame later.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(schedule, 50));
  window.addEventListener('popstate', schedule);
  window.addEventListener('storage', schedule);
  schedule();
}
