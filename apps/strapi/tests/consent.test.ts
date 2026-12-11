/**
 * The consent log (POST /api/consent): off by default (404), stored when on,
 * the IP hashed only with CONSENT_LOG_IP=hash, bad bodies refused, a rate
 * limit per IP, and no public read access.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

const UID = 'api::consent-record.consent-record';

let app: Awaited<ReturnType<typeof startStrapi>>;
let baseConfig: Record<string, unknown>;
let seq = 0;
const nextIp = () => `203.0.113.${(seq += 1)}`;

const record = (overrides: Record<string, unknown> = {}) => ({
  id: `visitor${Date.now().toString(36)}${(seq += 1)}`,
  version: 1,
  choices: { preferences: true, analytics: true, marketing: false },
  locale: 'en',
  ...overrides,
});

const post = (body: unknown, ip = nextIp()) =>
  fetch(`${app.url}/api/consent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });

const setConfig = (overrides: Record<string, unknown>) => app.strapi.config.set('consent', { ...baseConfig, ...overrides });

before(async () => {
  app = await startStrapi({ env: { IS_PROXIED: 'true', CONSENT_LOG: 'true', CONTACT_IP_SALT: 'consent-test-salt' } });
  baseConfig = app.strapi.config.get('consent');
});

after(async () => {
  await app?.stop();
});

beforeEach(() => setConfig({}));

describe('POST /api/consent', () => {
  it('stores the choices, without the IP by default', async () => {
    const body = record();
    const res = await post(body);
    assert.equal(res.status, 200);
    const [row] = await app.strapi.db.query(UID).findMany({ where: { consentId: body.id } });
    assert.ok(row);
    assert.equal(row.policyVersion, 1);
    assert.equal(row.analytics, true);
    assert.equal(row.marketing, false);
    assert.equal(row.ipHash, null);
    assert.equal(row.pageLocale, 'en');
  });

  it('keeps a hash of the IP with CONSENT_LOG_IP=hash', async () => {
    setConfig({ hashIp: true });
    const ip = nextIp();
    const body = record();
    assert.equal((await post(body, ip)).status, 200);
    const [row] = await app.strapi.db.query(UID).findMany({ where: { consentId: body.id } });
    assert.match(row.ipHash, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(row).includes(ip));
  });

  it('refuses a body that is not a consent record', async () => {
    assert.equal((await post({ id: 'x', version: 1 })).status, 400);
  });

  it('is 404 when the log is off', async () => {
    setConfig({ enabled: false });
    assert.equal((await post(record())).status, 404);
  });

  it('limits requests per IP', async () => {
    setConfig({ rateLimit: { max: 2, window: 600 } });
    const ip = nextIp();
    assert.equal((await post(record(), ip)).status, 200);
    assert.equal((await post(record(), ip)).status, 200);
    const res = await post(record(), ip);
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
  });

  it('has no read route', async () => {
    const res = await fetch(`${app.url}/api/consent-records`);
    assert.ok(res.status === 404 || res.status === 403, `status ${res.status}`);
  });
});
