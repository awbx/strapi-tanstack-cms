import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  acknowledgementEmail,
  contactConfig,
  createAttemptLimiter,
  hashIp,
  ipKey,
  notificationEmail,
  retryAfterSeconds,
  spamReason,
  validationErrors,
} from './contact.ts';

describe('contactConfig', () => {
  it('has defaults: 5 per 10 minutes per IP, 3 per hour per email, no email', () => {
    const config = contactConfig({ APP_KEYS: 'a,b' });
    assert.deepEqual(config.rateLimit, {
      ip: { max: 5, window: 600 },
      email: { max: 3, window: 3600 },
      attempts: { max: 20, window: 600 },
    });
    assert.deepEqual(config.toEmail, []);
    assert.equal(config.sendAck, false);
    assert.equal(config.minFillMs, 3000);
    assert.equal(config.maxLinks, 3);
    assert.equal(config.maxBodyBytes, 16384);
    assert.equal(config.turnstileSecret, undefined);
    assert.equal(config.ipSalt, 'a,b');
    assert.equal(config.retentionDays, 365);
  });

  it('keeps messages CONTACT_RETENTION_DAYS days, 0 for ever', () => {
    assert.equal(contactConfig({ APP_KEYS: 'a', CONTACT_RETENTION_DAYS: '30' }).retentionDays, 30);
    assert.equal(contactConfig({ APP_KEYS: 'a', CONTACT_RETENTION_DAYS: '0' }).retentionDays, 0);
    assert.throws(() => contactConfig({ APP_KEYS: 'a', CONTACT_RETENTION_DAYS: '-1' }), /CONTACT_RETENTION_DAYS/);
  });

  it('reads the environment', () => {
    const config = contactConfig({
      APP_KEYS: 'a',
      CONTACT_IP_SALT: 'salt',
      CONTACT_TO_EMAIL: 'team@example.com, sales@example.com',
      CONTACT_SEND_ACK: 'true',
      CONTACT_RATE_LIMIT_IP_MAX: '10',
      CONTACT_RATE_LIMIT_IP_WINDOW: '60',
      CONTACT_RATE_LIMIT_EMAIL_MAX: '0',
      CONTACT_MIN_FILL_SECONDS: '0',
      TURNSTILE_SECRET_KEY: 'secret',
      PUBLIC_URL: 'https://cms.example.com/strapi/',
    });
    assert.deepEqual(config.toEmail, ['team@example.com', 'sales@example.com']);
    assert.equal(config.sendAck, true);
    assert.equal(config.ipSalt, 'salt');
    assert.deepEqual(config.rateLimit.ip, { max: 10, window: 60 });
    assert.deepEqual(config.rateLimit.attempts, { max: 20, window: 60 });
    assert.equal(config.rateLimit.email.max, 0);
    assert.equal(config.minFillMs, 0);
    assert.equal(config.turnstileSecret, 'secret');
    assert.equal(config.publicUrl, 'https://cms.example.com/strapi');
  });

  it('refuses nonsense limits and a missing salt', () => {
    assert.throws(() => contactConfig({ APP_KEYS: 'a', CONTACT_RATE_LIMIT_IP_MAX: 'five' }), /CONTACT_RATE_LIMIT_IP_MAX/);
    assert.throws(() => contactConfig({ APP_KEYS: 'a', CONTACT_RATE_LIMIT_IP_WINDOW: '-1' }), /CONTACT_RATE_LIMIT_IP_WINDOW/);
    assert.throws(() => contactConfig({}), /CONTACT_IP_SALT/);
  });
});

describe('IP hash', () => {
  it('keys IPv4 on the address and IPv6 on its /64', () => {
    assert.equal(ipKey('203.0.113.7'), '203.0.113.7');
    assert.equal(ipKey('::ffff:203.0.113.7'), '203.0.113.7');
    assert.equal(ipKey('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
    assert.equal(ipKey('2001:0DB8:0001:0002:ffff:0:0:9'), '2001:db8:1:2::/64');
    assert.equal(ipKey('2001:db8::1'), '2001:db8:0:0::/64');
    assert.equal(ipKey(undefined), 'unknown');
  });

  it('is a keyed hash, never the address', () => {
    const hash = hashIp('203.0.113.7', 'salt');
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.ok(!hash.includes('203'));
    assert.equal(hashIp('203.0.113.7', 'salt'), hash);
    assert.notEqual(hashIp('203.0.113.7', 'other'), hash);
    assert.equal(hashIp('2001:db8:1:2::1', 'salt'), hashIp('2001:db8:1:2::2', 'salt'));
  });
});

describe('spamReason', () => {
  const config = { minFillMs: 3000, maxLinks: 3 };
  const human = { message: 'Hello there, a question.', elapsedMs: 12_000 };

  it('passes a person', () => {
    assert.equal(spamReason(human, config), null);
    assert.equal(spamReason({ ...human, website: '   ' }, config), null);
    assert.equal(spamReason({ ...human, message: 'see https://a.test https://b.test https://c.test' }, config), null);
  });

  it('flags the honeypot, a fast or untimed form and too many links', () => {
    assert.equal(spamReason({ ...human, website: 'https://spam.test' }, config), 'honeypot');
    assert.equal(spamReason({ ...human, elapsedMs: 900 }, config), 'too-fast');
    assert.equal(spamReason({ ...human, elapsedMs: undefined }, config), 'no-timing');
    assert.equal(spamReason({ ...human, message: 'https://a.test https://b.test https://c.test www.d.test' }, config), 'too-many-links');
    assert.equal(spamReason({ ...human, subject: 'https://a.test https://b.test', message: 'https://c.test https://d.test' }, config), 'too-many-links');
  });

  it('skips the timing check when the minimum is 0', () => {
    assert.equal(spamReason({ ...human, elapsedMs: undefined }, { ...config, minFillMs: 0 }), null);
  });
});

describe('rate limits', () => {
  const limit = { max: 3, window: 600 };
  const now = Date.parse('2026-01-01T12:00:00Z');
  const ago = (seconds: number) => new Date(now - seconds * 1000);

  it('waits until the max-th newest request leaves the window', () => {
    assert.equal(retryAfterSeconds([ago(10), ago(20)], limit, now), 0);
    assert.equal(retryAfterSeconds([ago(10), ago(300), ago(20)], limit, now), 300);
    assert.equal(retryAfterSeconds([ago(599.5), ago(599.6), ago(599.7)], limit, now), 1);
    assert.equal(retryAfterSeconds([ago(1), ago(1), ago(1)], { max: 0, window: 600 }, now), 0);
  });

  it('limits attempts in memory, per key, and lets them back as the window slides', () => {
    const limiter = createAttemptLimiter({ max: 2, window: 60 });
    assert.equal(limiter.hit('a', now), 0);
    assert.equal(limiter.hit('a', now + 10_000), 0);
    assert.equal(limiter.hit('a', now + 20_000), 40);
    assert.equal(limiter.hit('b', now + 20_000), 0);
    assert.equal(limiter.hit('a', now + 60_001), 0);
  });

  it('forgets the oldest keys past its size', () => {
    const limiter = createAttemptLimiter({ max: 1, window: 60 }, 2);
    limiter.hit('a', now);
    limiter.hit('b', now);
    limiter.hit('c', now);
    assert.equal(limiter.hit('a', now), 0);
  });
});

describe('emails', () => {
  const message = {
    documentId: 'doc1',
    name: 'Ada <script>',
    email: 'ada@example.com',
    company: 'Analytical',
    subject: 'Engines',
    message: '<b>Hi</b>\nSecond line',
    pagePath: '/contact',
    pageLocale: 'en',
  };

  it('notifies the team with the text as typed and an escaped HTML part, with an admin link', () => {
    const mail = notificationEmail(message, 'https://cms.example.com');
    assert.equal(mail.subject, '[Contact] Engines (Ada <script>)');
    assert.ok(mail.text.includes('<b>Hi</b>\nSecond line'), 'the text part keeps the message as typed');
    assert.ok(mail.text.includes('Page:    /contact (en)'));
    assert.ok(mail.text.includes('https://cms.example.com/admin/content-manager/collection-types/api::contact-message.contact-message/doc1'));
    assert.ok(mail.html.includes('&lt;b&gt;Hi&lt;/b&gt;') && mail.html.includes('Ada &lt;script&gt;'));
    assert.ok(!mail.html.includes('<b>') && !mail.html.includes('<script>'), 'nothing typed becomes markup');
  });

  it('keeps the subject on one line', () => {
    const mail = notificationEmail({ ...message, subject: 'Hi\r\nBcc: x@evil.test', name: 'A\nB' });
    assert.equal(mail.subject, '[Contact] Hi Bcc: x@evil.test (A B)');
  });

  it('acknowledges without echoing anything from the form', () => {
    const mail = acknowledgementEmail();
    assert.ok(!mail.text.includes('Ada'));
    assert.ok(mail.html.startsWith('<pre'));
  });

  it('reports zod issues like Strapi', () => {
    assert.deepEqual(validationErrors([{ path: ['email'], message: 'Bad' }]), [{ path: ['email'], message: 'Bad', name: 'ValidationError' }]);
  });
});
