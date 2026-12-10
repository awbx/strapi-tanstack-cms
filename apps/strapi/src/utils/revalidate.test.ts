import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { changesPublicContent, createRevalidator, revalidateConfigFromEnv, revalidateTargets } from './revalidate.ts';

const quiet = { info() {}, warn() {} };

describe('changesPublicContent', () => {
  it('purges on publish, unpublish and delete of content types', () => {
    for (const action of ['publish', 'unpublish', 'delete']) {
      assert.equal(changesPublicContent('api::article.article', action, true), true, action);
    }
  });

  it('does not purge when a draft is saved, but does for types without draft & publish', () => {
    assert.equal(changesPublicContent('api::article.article', 'update', true), false);
    assert.equal(changesPublicContent('api::article.article', 'create', true), false);
    assert.equal(changesPublicContent('api::article.article', 'discardDraft', true), false);
    assert.equal(changesPublicContent('api::global.global', 'update', false), true);
    assert.equal(changesPublicContent('api::category.category', 'create', false), true);
  });

  it('ignores reads, the inboxes and plugin types', () => {
    assert.equal(changesPublicContent('api::article.article', 'findMany', true), false);
    assert.equal(changesPublicContent('api::contact-message.contact-message', 'create', false), false);
    assert.equal(changesPublicContent('api::lead-form-submission.lead-form-submission', 'delete', false), false);
    assert.equal(changesPublicContent('api::newsletter-subscriber.newsletter-subscriber', 'update', false), false);
    assert.equal(changesPublicContent('plugin::users-permissions.user', 'update', false), false);
  });
});

describe('revalidateTargets', () => {
  const lookup = async () => [
    { address: '10.0.0.5', family: 4 },
    { address: '10.0.0.6', family: 4 },
    { address: 'fd00::7', family: 6 },
    { address: '10.0.0.5', family: 4 },
  ];

  it('is the URL itself without fan-out', async () => {
    assert.deepEqual(await revalidateTargets('http://client:3000/api/revalidate', false, lookup), ['http://client:3000/api/revalidate']);
  });

  it('is one URL per address of the host with fan-out', async () => {
    assert.deepEqual(await revalidateTargets('http://client:3000/api/revalidate', true, lookup), [
      'http://10.0.0.5:3000/api/revalidate',
      'http://10.0.0.6:3000/api/revalidate',
      'http://[fd00::7]:3000/api/revalidate',
    ]);
    assert.deepEqual(await revalidateTargets('http://10.1.1.1:3000/api/revalidate', true, lookup), ['http://10.1.1.1:3000/api/revalidate']);
  });
});

describe('createRevalidator', () => {
  function recorder({ delay = 0 } = {}) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      await new Promise((resolve) => setTimeout(resolve, delay));
      return new Response('{"purged":true}');
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  }

  it('POSTs the reason with the secret as Bearer', async () => {
    const { calls, fetchImpl } = recorder();
    const revalidator = createRevalidator({ url: 'http://client:3000/api/revalidate', secret: 's3cret', fetchImpl, log: quiet });
    await revalidator.ready();
    await revalidator.trigger({ uid: 'api::article.article', action: 'publish' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://client:3000/api/revalidate');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(new Headers(calls[0].init.headers).get('authorization'), 'Bearer s3cret');
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), { uid: 'api::article.article', action: 'publish' });
  });

  it('coalesces a burst into one call in flight and one queued', async () => {
    const { calls, fetchImpl } = recorder({ delay: 20 });
    const revalidator = createRevalidator({ url: 'http://client:3000/api/revalidate', secret: 's', fetchImpl, log: quiet });
    await revalidator.ready();
    await Promise.all(Array.from({ length: 10 }, (_, i) => revalidator.trigger({ uid: 'api::article.article', action: `publish-${i}` })));
    assert.equal(calls.length, 2);
  });

  it('sends nothing while Strapi boots, then one purge', async () => {
    const { calls, fetchImpl } = recorder();
    const revalidator = createRevalidator({ url: 'http://client:3000/api/revalidate', secret: 's', fetchImpl, log: quiet });
    await revalidator.trigger({ uid: 'api::page.page', action: 'publish' });
    await revalidator.trigger({ uid: 'api::page.page', action: 'publish' });
    assert.equal(calls.length, 0);
    await revalidator.ready();
    assert.equal(calls.length, 1);
  });

  it('only warns when the client cannot be reached, and is off without URL or secret', async () => {
    const warnings: string[] = [];
    const failing = (async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const revalidator = createRevalidator({ url: 'http://client:3000/api/revalidate', secret: 's', fetchImpl: failing, log: { info() {}, warn: (m) => warnings.push(m) } });
    await revalidator.ready();
    await revalidator.trigger({ uid: 'api::page.page', action: 'delete' });
    assert.match(warnings[0], /ECONNREFUSED/);
    assert.equal(createRevalidator({ url: 'http://client:3000/api/revalidate' }).enabled, false);
    assert.equal(createRevalidator({ secret: 's' }).enabled, false);
  });

  it('reads its settings from the environment', () => {
    assert.deepEqual(revalidateConfigFromEnv({ CLIENT_REVALIDATE_URL: ' http://client:3000/api/revalidate ', REVALIDATE_SECRET: 'x', CLIENT_REVALIDATE_FANOUT: 'true' }), {
      url: 'http://client:3000/api/revalidate',
      secret: 'x',
      fanout: true,
      timeoutMs: 3000,
    });
    assert.deepEqual(revalidateConfigFromEnv({}), { url: undefined, secret: undefined, fanout: false, timeoutMs: 3000 });
  });
});
