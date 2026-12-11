import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { scrubStrapiEvent, sentryConfig } from './sentry.ts';

describe('sentry', () => {
  it('is off without a DSN and scrubs every event when on', () => {
    assert.equal(sentryConfig({}).enabled, false);
    const config = sentryConfig({ SENTRY_DSN: 'https://k@glitchtip.example/1' });
    assert.equal(config.enabled, true);
    assert.equal(config.config.init.beforeSend, scrubStrapiEvent);
    assert.equal(config.config.init.sendDefaultPii, false);
  });

  it('drops bodies, cookies, credentials and sensitive query values', () => {
    const event = scrubStrapiEvent({
      request: {
        method: 'POST',
        url: 'https://cms.example/api/newsletter/webhooks/brevo?secret=abc&page=2',
        query_string: 'secret=abc&page=2&email=a%40b.c',
        data: { identifier: 'a@b.c', password: 'hunter2' },
        cookies: { strapi_admin_refresh: 'r' },
        headers: { authorization: 'Bearer x', cookie: 'a=b', 'user-agent': 'ua', 'X-Webhook-Secret': 's' },
      },
      user: { id: 7, email: 'a@b.c', ip_address: '1.2.3.4' },
      breadcrumbs: [{ data: { url: '/auth/reset-password?code=xyz' } }],
    })!;
    const text = JSON.stringify(event);
    for (const secret of ['hunter2', 'strapi_admin_refresh', 'Bearer x', 'a=b', 'abc', 'a%40b.c', 'a@b.c', 'xyz', '1.2.3.4']) {
      assert.ok(!text.includes(secret), `${secret} leaked: ${text}`);
    }
    assert.equal(event.request.headers['user-agent'], 'ua');
    assert.deepEqual(event.user, { id: 7 });
    assert.match(event.request.query_string, /page=2/);
  });

  it('does not report expected 4xx errors', () => {
    const validation = Object.assign(new Error('Invalid identifier or password'), { name: 'ValidationError' });
    assert.equal(scrubStrapiEvent({}, { originalException: validation }), null);
    assert.equal(scrubStrapiEvent({}, { originalException: Object.assign(new Error('x'), { status: 403 }) }), null);
    assert.ok(scrubStrapiEvent({}, { originalException: new Error('boom') }));
  });
});
