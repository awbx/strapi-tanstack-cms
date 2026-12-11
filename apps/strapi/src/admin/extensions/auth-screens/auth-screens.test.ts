import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { theme } from '../../theme.ts';
import { AUTH_COPY, AUTH_SCREENS, authCopyFor, authScreenOf, isDarkColor } from './copy.ts';
import { authTokens, contrast } from './tokens.ts';

describe('authScreenOf', () => {
  it('names the auth screen, with or without a proxy prefix', () => {
    assert.equal(authScreenOf('/admin/auth/login'), 'login');
    assert.equal(authScreenOf('/admin/auth/register-admin/'), 'register-admin');
    assert.equal(authScreenOf('/strapi/admin/auth/forgot-password'), 'forgot-password');
    assert.equal(authScreenOf('/admin/auth/reset-password'), 'reset-password');
  });

  it('is null outside the auth screens', () => {
    assert.equal(authScreenOf('/admin'), null);
    assert.equal(authScreenOf('/admin/content-manager'), null);
    assert.equal(authScreenOf('/admin/auth/unknown'), null);
    assert.equal(authScreenOf('/admin/auth/login/extra'), null);
    assert.equal(authScreenOf('/auth/sign-in'), null);
  });
});

describe('authCopyFor', () => {
  it('follows the interface language, English otherwise', () => {
    assert.equal(authCopyFor('fr').eyebrow.login, 'Bon retour');
    assert.equal(authCopyFor('fr-FR').highlight, 'accueil chaleureux.');
    assert.equal(authCopyFor('en').eyebrow.login, 'Welcome back');
    assert.equal(authCopyFor('de').eyebrow.login, 'Welcome back');
    assert.equal(authCopyFor(null).eyebrow.login, 'Welcome back');
  });

  it('has every string for every screen in every language', () => {
    for (const [lang, copy] of Object.entries(AUTH_COPY)) {
      for (const screen of AUTH_SCREENS) assert.ok(copy.eyebrow[screen], `${lang}: eyebrow.${screen}`);
      for (const key of ['tagline', 'highlight', 'text', 'orContinue'] as const) assert.ok(copy[key], `${lang}: ${key}`);
    }
  });
});

describe('isDarkColor', () => {
  it('reads the theme from the body colour', () => {
    assert.equal(isDarkColor('rgb(252, 250, 246)'), false); // light neutral100
    assert.equal(isDarkColor('rgb(11, 13, 20)'), true); // dark neutral100
    assert.equal(isDarkColor('rgba(11, 13, 20, 1)'), true);
  });

  it('is null when it cannot tell', () => {
    assert.equal(isDarkColor('rgba(0, 0, 0, 0)'), null);
    assert.equal(isDarkColor('transparent'), null);
  });
});

describe('authTokens', () => {
  for (const mode of ['light', 'dark'] as const) {
    const t = authTokens(mode, theme[mode].colors);

    it(`${mode}: every token is a colour`, () => {
      for (const [name, value] of Object.entries(t)) assert.match(value, /^#[0-9a-f]{6}$/i, name);
    });

    // The text pairs the screens use, at WCAG AA: 4.5:1, 3:1 for large text (the panel's 48-60px tagline).
    const pairs: [string, string, string, number][] = [
      ['ink on page', '--acme-auth-ink', '--acme-auth-bg', 4.5],
      ['ink on fields', '--acme-auth-ink', '--acme-auth-card', 4.5],
      ['muted on page', '--acme-auth-muted', '--acme-auth-bg', 4.5],
      ['eyebrow and links on page', '--acme-auth-primary', '--acme-auth-bg', 4.5],
      ['button text', '--acme-auth-on-primary', '--acme-auth-button', 4.5],
      ['panel text', '--acme-auth-panel-fg', '--acme-auth-panel-bg', 4.5],
      ['panel highlight (large)', '--acme-auth-panel-highlight', '--acme-auth-panel-bg', 3],
    ];
    for (const [label, fg, bg, min] of pairs) {
      it(`${mode}: ${label} at ${min}:1`, () => {
        const ratio = contrast(t[fg], t[bg]);
        assert.ok(ratio >= min, `${fg} on ${bg}: ${ratio.toFixed(2)}`);
      });
    }
  }
});

/** A selector list split on its top-level commas (not those inside `:is()`, `:not()`). */
function splitTopLevel(list: string): string[] {
  const out = [''];
  let depth = 0;
  for (const ch of list) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}

describe('auth-screens.css', () => {
  const css = readFileSync(new URL('./auth-screens.css', import.meta.url), 'utf8');

  it('styles nothing outside the auth screens', () => {
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}@]+(?=\{)/g) ?? [];
    const selectors = rules
      .flatMap(splitTopLevel)
      .map((s) => s.trim())
      .filter((s) => s && !/^(\(|media|-?\d|to|from)/.test(s) && !s.startsWith('('));
    assert.ok(selectors.length > 20);
    for (const selector of selectors) assert.match(selector, /^html\[data-acme-auth\]/, selector);
  });

  it('reads only tokens that index.ts sets', () => {
    const set = new Set(Object.keys(authTokens('light', theme.light.colors)));
    for (const [, name] of css.matchAll(/var\((--acme-auth-[a-z-]+)/g)) assert.ok(set.has(name), name);
  });
});
