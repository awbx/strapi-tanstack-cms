import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { parse } from '../src/args.ts';
import {
  applyBrandToAdminTheme,
  applyBrandToCss,
  applySiteNameToSeed,
  applySiteNameToWordmark,
  brandPalette,
  contrast,
  hexToOklch,
  normalizeHex,
  oklchToHex,
} from '../src/brand.ts';
import { ENV_FILES, generateSecrets, getEnv, meilisearchKey, MEILISEARCH_KEY_UIDS, renderEnv, secret, setEnv } from '../src/env.ts';
import { DEFAULT_FEATURES, featureEnv, featureNotes, validateFeatures } from '../src/features.ts';
import { localeNotes, localesConfig, resolveLocales } from '../src/locales.ts';
import { toValidName, validateName } from '../src/name.ts';
import { removeImporter } from '../src/template.ts';

const repo = new URL('../../../', import.meta.url);
const repoFile = (path: string) => readFileSync(new URL(path, repo), 'utf8');

describe('arguments', () => {
  it('reads the directory and every flag', () => {
    const args = parse([
      'my-site',
      '--name',
      '@acme/site',
      '--features',
      'search,forms',
      '--default-locale',
      'fr',
      '--locales',
      'fr, en ,ar',
      '--site-name',
      'Acme Docs',
      '--brand-color',
      '#2563eb',
      '--ref',
      'main',
      '--template',
      '../template',
      '-y',
      '--no-install',
      '--no-git',
      '--docker',
      '--force',
    ]);
    assert.deepEqual(args, {
      dir: 'my-site',
      name: '@acme/site',
      features: ['search', 'forms'],
      auth: undefined,
      defaultLocale: 'fr',
      locales: ['fr', 'en', 'ar'],
      siteName: 'Acme Docs',
      brandColor: '#2563eb',
      ref: 'main',
      template: '../template',
      yes: true,
      install: false,
      git: false,
      docker: true,
      force: true,
      help: false,
      version: false,
    });
  });

  it('leaves unset what is not given (asked or defaulted later)', () => {
    const args = parse([]);
    assert.equal(args.dir, undefined);
    assert.equal(args.features, undefined);
    assert.equal(args.install, undefined);
    assert.equal(args.git, undefined);
    assert.equal(args.yes, false);
  });

  it('"none" keeps no feature; sign-in methods keep accounts', () => {
    assert.deepEqual(parse(['--features', 'none']).features, []);
    assert.deepEqual(parse(['--features', 'search', '--auth', 'password,magic-link']).features, ['search', 'accounts']);
    assert.deepEqual(parse(['--auth', 'password']).auth, ['password']);
  });

  it('refuses unknown flags, features, methods and two directories', () => {
    assert.throws(() => parse(['--colour', 'red']));
    assert.throws(() => parse(['--features', 'search,blog']), /unknown "blog"/);
    assert.throws(() => parse(['--auth', 'sms']), /unknown "sms"/);
    assert.throws(() => parse(['a', 'b']), /One directory/);
  });
});

describe('names', () => {
  it('accepts npm names', () => {
    for (const name of ['my-site', 'site2', '@acme/site', 'a.b_c~d']) assert.equal(validateName(name), undefined, name);
  });

  it('refuses what npm refuses', () => {
    for (const name of ['', 'My-Site', '.site', '_site', 'my site', 'node_modules', 'a'.repeat(215), 'site!', '@acme/', ' site']) {
      assert.ok(validateName(name), name);
    }
  });

  it('makes a valid name from a directory', () => {
    assert.equal(toValidName('My Site!'), 'my-site');
    assert.equal(toValidName('  ..Cool__Project  '), 'cool__project');
    assert.equal(toValidName('***'), 'my-site');
    assert.equal(validateName(toValidName('Ünïcode Dir')), undefined);
  });
});

describe('secrets and .env files', () => {
  it('makes long random secrets', () => {
    const a = secret();
    assert.equal(a.length, 43);
    assert.match(a, /^[A-Za-z0-9_-]+$/);
    assert.notEqual(a, secret());
  });

  it('gives every secret at least 32 characters, APP_KEYS four keys', () => {
    const secrets = generateSecrets();
    for (const [key, value] of Object.entries(secrets)) {
      for (const part of key === 'APP_KEYS' ? value.split(',') : [value]) assert.ok(part.length >= 32, key);
    }
    assert.equal(secrets.APP_KEYS.split(',').length, 4);
    assert.equal(new Set(Object.values(secrets)).size, Object.keys(secrets).length);
  });

  it('derives the Meilisearch keys like scripts/meilisearch-keys.sh', () => {
    // The dev master key and the keys .env.example lists for it.
    const example = repoFile('.env.example');
    const master = getEnv(example, 'MEILISEARCH_MASTER_KEY')!;
    assert.equal(meilisearchKey(master, MEILISEARCH_KEY_UIDS.MEILISEARCH_ADMIN_KEY), getEnv(example, 'MEILISEARCH_ADMIN_KEY'));
    assert.equal(meilisearchKey(master, MEILISEARCH_KEY_UIDS.MEILISEARCH_SEARCH_KEY), getEnv(example, 'MEILISEARCH_SEARCH_KEY'));
    const script = repoFile('scripts/meilisearch-keys.sh');
    for (const uid of Object.values(MEILISEARCH_KEY_UIDS)) assert.ok(script.includes(uid), uid);
    const secrets = generateSecrets();
    assert.equal(secrets.MEILISEARCH_ADMIN_KEY, meilisearchKey(secrets.MEILISEARCH_MASTER_KEY, MEILISEARCH_KEY_UIDS.MEILISEARCH_ADMIN_KEY));
  });

  it('sets a value on an active line, else uncomments, else appends', () => {
    const text = 'A=1\n# B=example   # comment\nC=\n';
    assert.equal(setEnv(text, 'A', 'x'), 'A=x\n# B=example   # comment\nC=\n');
    assert.equal(setEnv(text, 'B', 'y'), 'A=1\nB=y\nC=\n');
    assert.equal(setEnv(text, 'C', '$1z'), 'A=1\n# B=example   # comment\nC=$1z\n');
    assert.equal(setEnv(text, 'D', 'w'), `${text}D=w\n`);
    assert.equal(setEnv('E=1', 'D', 'w'), 'E=1\nD=w\n');
  });

  it('every key the files get exists in their examples or is appended once', () => {
    for (const [file, keys] of Object.entries(ENV_FILES)) {
      const secrets = generateSecrets();
      const text = renderEnv(repoFile(`${file}.example`), Object.fromEntries(keys.map((key) => [key, secrets[key]])));
      for (const key of keys) {
        assert.equal(getEnv(text, key), secrets[key], `${file} ${key}`);
        assert.equal(text.match(new RegExp(`^${key}=`, 'gm'))?.length, 1, `${file} ${key} once`);
      }
    }
  });
});

describe('features', () => {
  it('maps the kept features to CMS_FEATURES_* switches', () => {
    assert.deepEqual(featureEnv({ features: DEFAULT_FEATURES, authMethods: [] }), {
      CMS_FEATURES_AUTH: '0',
      CMS_FEATURES_SEARCH: '1',
      CMS_FEATURES_FORMS: '1',
      CMS_FEATURES_NEWSLETTER: '1',
      CMS_FEATURES_CONSENT: '1',
    });
    assert.deepEqual(featureEnv({ features: ['accounts', 'workflow-example'], authMethods: ['access-control', 'password', 'phone-otp'] }), {
      CMS_FEATURES_AUTH: 'password,phone-otp,access-control',
      CMS_FEATURES_SEARCH: '0',
      CMS_FEATURES_FORMS: '0',
      CMS_FEATURES_NEWSLETTER: '0',
      CMS_FEATURES_CONSENT: '0',
      CMS_FEATURES_WORKFLOW_EXAMPLE: '1',
    });
  });

  it('writes values @cms/shared parses', async () => {
    const { parseAuthOverride } = await import('../../shared/src/features.ts');
    assert.deepEqual(parseAuthOverride(featureEnv({ features: ['accounts'], authMethods: ['password', 'magic-link', 'access-control'] }).CMS_FEATURES_AUTH), {
      enabled: true,
      password: true,
      magicLink: true,
      phoneOtp: false,
      accessControl: true,
    });
    assert.equal(parseAuthOverride('0')?.enabled, false);
  });

  it('every switch is a variable of the template', () => {
    const shared = repoFile('packages/shared/src/features.ts');
    const turbo = repoFile('turbo.json');
    for (const key of Object.keys(featureEnv({ features: ['workflow-example'], authMethods: [] }))) {
      assert.ok(shared.includes(`process.env.${key}`), key);
      assert.ok(turbo.includes(`"${key}"`), key);
    }
  });

  it('needs a sign-in method for accounts', () => {
    assert.deepEqual(validateFeatures({ features: ['accounts'], authMethods: ['password'] }), []);
    assert.equal(validateFeatures({ features: ['accounts'], authMethods: ['access-control'] }).length, 1);
    assert.deepEqual(validateFeatures({ features: ['search'], authMethods: [] }), []);
  });

  it('notes the example without accounts', () => {
    assert.match(featureNotes({ features: ['workflow-example'], authMethods: [] }).join('\n'), /needs accounts/);
  });
});

describe('languages', () => {
  it('puts the default first and drops duplicates', () => {
    assert.deepEqual(resolveLocales('fr', ['en', 'fr', 'ar']), { defaultLocale: 'fr', locales: ['fr', 'en', 'ar'] });
    assert.throws(() => resolveLocales('xx', []), /Unknown locale "xx"/);
  });

  it('writes the seed config with Strapi names', () => {
    assert.deepEqual(localesConfig({ defaultLocale: 'ar', locales: ['ar', 'fr'] }), {
      defaultLocale: 'ar',
      locales: [
        { code: 'ar', name: 'Arabic (ar)' },
        { code: 'fr', name: 'French (fr)' },
      ],
    });
  });

  it('matches the template seed config shape', () => {
    assert.deepEqual(JSON.parse(repoFile('apps/strapi/data/locales.json')), localesConfig({ defaultLocale: 'en', locales: ['en', 'fr'] }));
  });

  it('says what happens to locales without content or catalogs', () => {
    assert.deepEqual(localeNotes({ defaultLocale: 'en', locales: ['en', 'fr'] }), []);
    const notes = localeNotes({ defaultLocale: 'en', locales: ['en', 'es'] }).join('\n');
    assert.match(notes, /Spanish: no demo content/);
    assert.match(notes, /fall back to English/);
    assert.match(localeNotes({ defaultLocale: 'de', locales: ['de'] }).join('\n'), /seeded as the German version/);
  });
});

describe('brand', () => {
  it('converts colours to OKLCH and back', () => {
    assert.equal(normalizeHex('ABC'), '#aabbcc');
    assert.equal(normalizeHex('#12345g'), undefined);
    // The template's vermilion: oklch(0.555 0.2 33) is #ce2e09 (apps/strapi/src/admin/theme.ts).
    const vermilion = hexToOklch('#ce2e09');
    assert.ok(Math.abs(vermilion.l - 0.555) < 0.005 && Math.abs(vermilion.c - 0.2) < 0.005 && Math.abs(vermilion.h - 33) < 1);
    for (const hex of ['#2563eb', '#000000', '#ffffff', '#14b8a6']) assert.equal(oklchToHex(hexToOklch(hex)), hex);
    assert.equal(oklchToHex({ l: 0.9, c: 0.4, h: 30 }).length, 7); // out of gamut: clipped
  });

  it('computes WCAG contrast', () => {
    assert.equal(contrast('#000000', '#ffffff').toFixed(1), '21.0');
    assert.equal(contrast('#777777', '#777777'), 1);
  });

  it('warns about low contrast and puts ink on light brand colours', () => {
    assert.deepEqual(brandPalette('#1d4ed8').warnings, []);
    const yellow = brandPalette('#facc15');
    assert.equal(yellow.light.foregroundHex, '#12161f');
    assert.ok(yellow.warnings.some((warning) => /links/.test(warning)));
    assert.ok(brandPalette('#7b7b7b').warnings.some((warning) => /buttons/.test(warning)));
    const dark = brandPalette('#1e3a8a');
    assert.ok(contrast(dark.dark.primaryHex, '#0b0d14') >= 4.5);
  });

  it('rewrites the primary tokens of both themes in styles.css', () => {
    const css = repoFile('apps/client/src/styles.css');
    const palette = brandPalette('#2563eb');
    const out = applyBrandToCss(css, palette);
    const root = out.slice(out.indexOf(':root {'), out.indexOf('\n}', out.indexOf(':root {')));
    const dark = out.slice(out.indexOf('.dark {'), out.indexOf('\n}', out.indexOf('.dark {')));
    for (const token of ['--primary', '--ring', '--chart-1', '--sidebar-primary', '--sidebar-ring']) {
      assert.ok(root.includes(`${token}: ${palette.light.primary};`), token);
      assert.ok(dark.includes(`${token}: ${palette.dark.primary};`), token);
    }
    assert.ok(!root.includes('oklch(0.555 0.2 33)'));
    assert.equal(out.length - css.length < 400, true);
  });

  it('rewrites the admin palette', () => {
    const theme = repoFile('apps/strapi/src/admin/theme.ts');
    const out = applyBrandToAdminTheme(theme, brandPalette('#2563eb'));
    assert.match(out, /primary600: '#2563eb'/);
    assert.ok(!out.includes("'#ce2e09'"));
    assert.equal(out.match(/from the brand colour/g)?.length, 16);
    assert.match(out, /focus: focusRing\('37, 99, 235'\)/);
  });

  it('names the site in the seed and the wordmark', () => {
    const en = JSON.parse(repoFile('apps/strapi/data/en.json'));
    const out = applySiteNameToSeed(en, 'Atlas') as typeof en;
    assert.equal(out.global.metaTitleSuffix, 'Atlas');
    assert.equal(out.global.footer.smallText, '© Atlas. All rights reserved.');
    assert.ok(!JSON.stringify(out.global).includes('Acme'));
    assert.deepEqual(out.pages, en.pages);
    const wordmark = applySiteNameToWordmark(repoFile('apps/client/src/components/layout/brand-mark.tsx'), 'A & B');
    assert.match(wordmark, /A \{'&'\} B<span className="text-primary">/);
  });
});

describe('lockfile', () => {
  it('drops one importer and nothing else', () => {
    const lock = ['importers:', '', '  apps/a:', '    dependencies:', '      x: 1', '', '  packages/cli:', '    dependencies:', '      y: 1', '', '  packages/z:', '    dependencies: {}', '', 'packages:', ''].join('\n');
    assert.equal(
      removeImporter(lock, 'packages/cli'),
      ['importers:', '', '  apps/a:', '    dependencies:', '      x: 1', '', '  packages/z:', '    dependencies: {}', '', 'packages:', ''].join('\n'),
    );
    assert.equal(removeImporter(lock, 'packages/none'), lock);
  });
});
