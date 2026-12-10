import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { previewEntryUrl, signPreviewGrant, verifyPreviewGrant, type PreviewGrant } from './preview.ts';

const SECRET = 'test-preview-secret';
const NOW = Date.UTC(2026, 0, 1);
const grant: PreviewGrant = { purpose: 'entry', path: '/about', status: 'draft', locale: 'fr', expires: NOW / 1000 + 60 };

describe('preview grants', () => {
  it('verifies its own signature', async () => {
    const signature = await signPreviewGrant(SECRET, grant);
    assert.match(signature, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(await verifyPreviewGrant(SECRET, grant, signature, NOW), true);
  });

  it('rejects another secret, a changed grant, an expired one, garbage', async () => {
    const signature = await signPreviewGrant(SECRET, grant);
    assert.equal(await verifyPreviewGrant('other', grant, signature, NOW), false);
    assert.equal(await verifyPreviewGrant(SECRET, { ...grant, path: '/secret' }, signature, NOW), false);
    assert.equal(await verifyPreviewGrant(SECRET, { ...grant, status: 'published' }, signature, NOW), false);
    assert.equal(await verifyPreviewGrant(SECRET, { ...grant, locale: undefined }, signature, NOW), false);
    assert.equal(await verifyPreviewGrant(SECRET, { ...grant, purpose: 'session' }, signature, NOW), false);
    assert.equal(await verifyPreviewGrant(SECRET, grant, signature, (grant.expires + 1) * 1000), false);
    assert.equal(await verifyPreviewGrant(SECRET, grant, 'not base64!', NOW), false);
    assert.equal(await verifyPreviewGrant(SECRET, grant, '', NOW), false);
    assert.equal(await verifyPreviewGrant('', grant, signature, NOW), false);
  });

  it('refuses to sign without a secret', async () => {
    await assert.rejects(signPreviewGrant('', grant));
  });

  it('builds the entry URL the client checks', async () => {
    const url = new URL(await previewEntryUrl('https://site.example', SECRET, { path: '/about', status: 'draft', locale: 'fr' }, { now: NOW, ttlSeconds: 60 }));
    assert.equal(`${url.origin}${url.pathname}`, 'https://site.example/api/preview');
    assert.equal(url.searchParams.get('path'), '/about');
    assert.equal(url.searchParams.get('expires'), String(grant.expires));
    assert.equal(url.searchParams.has('secret'), false);
    assert.equal(await verifyPreviewGrant(SECRET, grant, url.searchParams.get('signature')!, NOW), true);
  });
});
