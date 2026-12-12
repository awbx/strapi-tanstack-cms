import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  AUTH_FEATURES,
  FEATURE_SWITCHES,
  FEATURES,
  featureSwitchValues,
  NEWSLETTER_FEATURES,
  parseAuthOverride,
  resolveFeatures,
} from './features.ts';
import { WORKFLOW_EXAMPLE_FEATURES } from './features.ts'; // workflow-example

/** AUTH_FEATURES as a fresh process sees it with CMS_FEATURES_AUTH set to `value`. */
const resolvedWith = (value: string | undefined) => {
  const env = { ...process.env };
  delete env.CMS_FEATURES_AUTH;
  if (value !== undefined) env.CMS_FEATURES_AUTH = value;
  const module = JSON.stringify(new URL('./features.ts', import.meta.url).href);
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${module}); console.log(JSON.stringify(m.AUTH_FEATURES))`],
    { env, encoding: 'utf8' },
  );
  return JSON.parse(out) as typeof AUTH_FEATURES;
};

describe('AUTH_FEATURES', () => {
  it('follows FEATURES when CMS_FEATURES_AUTH is unset', () => {
    assert.equal(resolvedWith(undefined).enabled, FEATURES.auth.enabled);
    assert.equal(resolvedWith('').enabled, FEATURES.auth.enabled);
  });

  it('CMS_FEATURES_AUTH=1 turns on every method without a third-party secret', () => {
    const features = resolvedWith('1');
    assert.equal(features.enabled, true);
    assert.equal(features.password, true);
    assert.equal(features.magicLink, true);
    assert.equal(features.phoneOtp, true);
    assert.equal(features.accessControl, true);
    assert.deepEqual(features.oauth, FEATURES.auth.methods.oauth);
    assert.equal(features.emailConfirmation, FEATURES.auth.emailConfirmation);
  });

  it('CMS_FEATURES_AUTH=0 turns auth off', () => {
    const features = resolvedWith('0');
    assert.equal(features.enabled, false);
    assert.equal(features.password, false);
    assert.deepEqual(features.oauth, []);
  });

  it('a list turns auth on with exactly the listed methods', () => {
    const features = resolvedWith('password, magic-link,access-control');
    assert.equal(features.enabled, true);
    assert.equal(features.password, true);
    assert.equal(features.magicLink, true);
    assert.equal(features.phoneOtp, false);
    assert.equal(features.accessControl, true);
    assert.deepEqual(features.oauth, FEATURES.auth.methods.oauth);
  });

  it('OAuth providers are list items, shown in button order', () => {
    const features = resolvedWith('password,google,microsoft');
    assert.equal(features.password, true);
    assert.equal(features.magicLink, false);
    assert.deepEqual(features.oauth, ['microsoft', 'google']);
    assert.deepEqual(resolvedWith('oidc').oauth, ['oidc']);
    assert.equal(resolvedWith('oidc').password, false);
  });
});

describe('parseAuthOverride', () => {
  it('rejects an unknown item', () => {
    assert.throws(() => parseAuthOverride('password,sms'), /unknown item "sms"/);
  });

  it('is no override when unset or empty', () => {
    assert.equal(parseAuthOverride(undefined), undefined);
    assert.equal(parseAuthOverride(' '), undefined);
  });
});

/** NEWSLETTER_FEATURES as a fresh process sees it with CMS_FEATURES_NEWSLETTER set to `value`. */
const newsletterWith = (value: string | undefined) => {
  const env = { ...process.env };
  delete env.CMS_FEATURES_NEWSLETTER;
  if (value !== undefined) env.CMS_FEATURES_NEWSLETTER = value;
  const module = JSON.stringify(new URL('./features.ts', import.meta.url).href);
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${module}); console.log(JSON.stringify(m.NEWSLETTER_FEATURES))`],
    { env, encoding: 'utf8' },
  );
  return JSON.parse(out) as typeof NEWSLETTER_FEATURES;
};

describe('NEWSLETTER_FEATURES', () => {
  it('is on by default and follows FEATURES when CMS_FEATURES_NEWSLETTER is unset', () => {
    assert.equal(FEATURES.newsletter.enabled, true);
    assert.equal(newsletterWith(undefined).enabled, FEATURES.newsletter.enabled);
    assert.equal(newsletterWith('').enabled, FEATURES.newsletter.enabled);
  });

  it('CMS_FEATURES_NEWSLETTER=0 turns it off, =1 on', () => {
    assert.equal(newsletterWith('0').enabled, false);
    assert.equal(newsletterWith('false').enabled, false);
    assert.equal(newsletterWith('1').enabled, true);
  });
});

// workflow-example:begin
/** WORKFLOW_EXAMPLE_FEATURES as a fresh process sees it with both overrides. */
const workflowWith = (auth: string | undefined, workflow: string | undefined) => {
  const env = { ...process.env };
  delete env.CMS_FEATURES_AUTH;
  delete env.CMS_FEATURES_WORKFLOW_EXAMPLE;
  if (auth !== undefined) env.CMS_FEATURES_AUTH = auth;
  if (workflow !== undefined) env.CMS_FEATURES_WORKFLOW_EXAMPLE = workflow;
  const module = JSON.stringify(new URL('./features.ts', import.meta.url).href);
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${module}); console.log(JSON.stringify(m.WORKFLOW_EXAMPLE_FEATURES))`],
    { env, encoding: 'utf8' },
  );
  return JSON.parse(out) as typeof WORKFLOW_EXAMPLE_FEATURES;
};

describe('WORKFLOW_EXAMPLE_FEATURES', () => {
  it('follows FEATURES when unset', () => {
    assert.equal(workflowWith(undefined, undefined).enabled, FEATURES.auth.enabled && FEATURES.workflowExample.enabled);
  });

  it('CMS_FEATURES_WORKFLOW_EXAMPLE=1 turns it on when auth is on', () => {
    assert.equal(workflowWith('1', '1').enabled, true);
  });

  it('stays off without auth', () => {
    assert.equal(workflowWith('0', '1').enabled, false);
  });

  it('CMS_FEATURES_WORKFLOW_EXAMPLE=0 turns it off', () => {
    assert.equal(workflowWith('1', '0').enabled, false);
  });
});
// workflow-example:end

/** SEARCH_FEATURES as a fresh process sees it with CMS_FEATURES_SEARCH set to `value`. */
const searchWith = (value: string | undefined) => {
  const env = { ...process.env };
  delete env.CMS_FEATURES_SEARCH;
  if (value !== undefined) env.CMS_FEATURES_SEARCH = value;
  const module = JSON.stringify(new URL('./features.ts', import.meta.url).href);
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${module}); console.log(JSON.stringify(m.SEARCH_FEATURES))`],
    { env, encoding: 'utf8' },
  );
  return JSON.parse(out) as { enabled: boolean };
};

describe('SEARCH_FEATURES', () => {
  it('follows FEATURES when CMS_FEATURES_SEARCH is unset (on by default)', () => {
    assert.equal(FEATURES.search.enabled, true);
    assert.equal(searchWith(undefined).enabled, true);
  });

  it('CMS_FEATURES_SEARCH=0 turns it off, =1 on', () => {
    assert.equal(searchWith('0').enabled, false);
    assert.equal(searchWith('false').enabled, false);
    assert.equal(searchWith('1').enabled, true);
  });

  it('an empty value is no override', () => {
    assert.equal(searchWith('').enabled, FEATURES.search.enabled);
  });
});

/** FORMS_FEATURES as a fresh process sees it with CMS_FEATURES_FORMS set to `value`. */
const formsWith = (value: string | undefined) => {
  const env = { ...process.env };
  delete env.CMS_FEATURES_FORMS;
  if (value !== undefined) env.CMS_FEATURES_FORMS = value;
  const module = JSON.stringify(new URL('./features.ts', import.meta.url).href);
  const out = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', `const m = await import(${module}); console.log(JSON.stringify(m.FORMS_FEATURES))`],
    { env, encoding: 'utf8' },
  );
  return JSON.parse(out) as { enabled: boolean };
};

describe('FORMS_FEATURES', () => {
  it('is on by default', () => {
    assert.equal(FEATURES.forms.enabled, true);
    assert.equal(formsWith(undefined).enabled, true);
    assert.equal(formsWith('').enabled, true);
  });

  it('CMS_FEATURES_FORMS=0 turns it off, =1 on', () => {
    assert.equal(formsWith('0').enabled, false);
    assert.equal(formsWith('false').enabled, false);
    assert.equal(formsWith('1').enabled, true);
  });
});

/** The module's exports as a browser loads it: no `process`, the switches on the global /app-config set. */
const browserWith = (global: Record<string, string> | undefined, env: Record<string, string> = {}) => {
  const module = JSON.stringify(new URL('./features.ts', import.meta.url).href);
  const setup = global ? `globalThis.__CMS_FEATURES__ = ${JSON.stringify(global)};` : '';
  const out = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `${setup} const m = await import(${module}); console.log(JSON.stringify({ auth: m.AUTH_FEATURES, search: m.SEARCH_FEATURES, forms: m.FORMS_FEATURES }))`,
    ],
    { env: { ...process.env, CMS_FEATURES_AUTH: '', CMS_FEATURES_SEARCH: '', CMS_FEATURES_FORMS: '', ...env }, encoding: 'utf8' },
  );
  return JSON.parse(out) as { auth: typeof AUTH_FEATURES; search: { enabled: boolean }; forms: { enabled: boolean } };
};

describe('runtime switches', () => {
  it('featureSwitchValues keeps only the switches that are set', () => {
    assert.deepEqual(
      featureSwitchValues({ CMS_FEATURES_SEARCH: '0', CMS_FEATURES_FORMS: ' ', CMS_FEATURES_UNKNOWN: '1', APP_KEYS: 'secret' }),
      { CMS_FEATURES_SEARCH: '0' },
    );
  });

  it('FEATURE_SWITCHES lists every switch resolveFeatures reads', () => {
    const source = readFileSync(new URL('./features.ts', import.meta.url), 'utf8');
    const read = new Set([...source.matchAll(/switches\.(CMS_FEATURES_\w+)/g)].map((m) => m[1]));
    assert.deepEqual([...read].sort(), [...FEATURE_SWITCHES].sort());
  });

  it('resolveFeatures is FEATURES without switches', () => {
    const features = resolveFeatures({});
    assert.equal(features.auth.enabled, FEATURES.auth.enabled);
    assert.equal(features.search.enabled, FEATURES.search.enabled);
    assert.equal(features.forms.enabled, FEATURES.forms.enabled);
    assert.equal(features.consent.enabled, FEATURES.consent.enabled);
    assert.equal(features.newsletter.enabled, FEATURES.newsletter.enabled);
  });

  it('resolveFeatures applies the switches', () => {
    const features = resolveFeatures({ CMS_FEATURES_AUTH: 'password,google', CMS_FEATURES_SEARCH: '0', CMS_FEATURES_CONSENT: 'false', CMS_FEATURES_FORMS: '1' });
    assert.equal(features.auth.enabled, true);
    assert.equal(features.auth.password, true);
    assert.equal(features.auth.magicLink, false);
    assert.deepEqual(features.auth.oauth, ['google']);
    assert.equal(features.search.enabled, false);
    assert.equal(features.consent.enabled, false);
    assert.equal(features.forms.enabled, true);
  });

  it('a browser reads the switches its server sent, never its own environment', () => {
    const features = browserWith({ CMS_FEATURES_AUTH: '1', CMS_FEATURES_SEARCH: '0' }, { CMS_FEATURES_FORMS: '0' });
    assert.equal(features.auth.enabled, true);
    assert.equal(features.search.enabled, false);
    // The global wins over process.env: the server's switches, not this process's.
    assert.equal(features.forms.enabled, FEATURES.forms.enabled);
  });

  it('a server reads its environment', () => {
    const features = browserWith(undefined, { CMS_FEATURES_SEARCH: '0', CMS_FEATURES_AUTH: '1' });
    assert.equal(features.search.enabled, false);
    assert.equal(features.auth.enabled, true);
  });
});
