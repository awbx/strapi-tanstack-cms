/**
 * auth-extras' pending magic links and codes (`auth_verifications`): the
 * requester's IP is kept as a keyed hash only (the per-IP limit still
 * counts), and a daily cleanup deletes rows a day past their expiry.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const VERIFICATION = 'plugin::auth-extras.auth-verification';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let seq = 0;
const email = () => `verif${Date.now().toString(36)}${(seq += 1)}@example.com`;

before(async () => {
  app = await startStrapi({ env: { IS_PROXIED: 'true' } });
  api = client(app.url);
});

after(async () => {
  await app?.stop();
});

describe('auth verifications', () => {
  it('store a keyed hash of the IP, never the IP, and still limit per IP', async () => {
    const ip = '203.0.113.77';
    const address = email();
    assert.equal((await api.post('/api/auth/magic-link/send', { email: address }, { headers: { 'x-forwarded-for': ip } })).status, 204);
    const [row] = await app.strapi.db.query(VERIFICATION).findMany({ where: { identifier: address } });
    assert.match(row.ip, /^[0-9a-f]{64}$/);
    assert.ok(!row.ip.includes('203.0.113'));

    const { maxPerIp } = app.strapi.config.get('plugin::auth-extras').rateLimit;
    let status = 204;
    for (let i = 0; i < maxPerIp + 1 && status === 204; i += 1) {
      status = (await api.post('/api/auth/magic-link/send', { email: email() }, { headers: { 'x-forwarded-for': ip } })).status;
    }
    assert.equal(status, 429, 'the per-IP limit counts hashed IPs');
  });

  it('a daily cleanup deletes rows a day past their expiry', async () => {
    const { purgeVerifications } = app.requireDist('src/plugins/auth-extras/server/bootstrap.js');
    const old = email();
    const fresh = email();
    const base = { type: 'magic_link', tokenHash: 'x'.repeat(64), attempts: 0 };
    await app.strapi.db.query(VERIFICATION).create({ data: { ...base, identifier: old, expiresAt: new Date(Date.now() - 2 * 86_400_000) } });
    await app.strapi.db.query(VERIFICATION).create({ data: { ...base, identifier: fresh, expiresAt: new Date(Date.now() - 3_600_000) } });
    assert.ok((await purgeVerifications(app.strapi)) >= 1);
    assert.equal(await app.strapi.db.query(VERIFICATION).count({ where: { identifier: old } }), 0);
    assert.equal(await app.strapi.db.query(VERIFICATION).count({ where: { identifier: fresh } }), 1);
  });
});
