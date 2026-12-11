/**
 * The newsletter's pure parts: configuration, signed links, emails and their
 * headers, the provider adapters' requests (fetch mocked) and the backoff.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, it } from 'node:test';

import { newsletterConfig } from './config.ts';
import { confirmationEmail, emailLocale, newsletterLinks, welcomeEmail } from './emails.ts';
import {
  backoffSeconds,
  brevoProvider,
  createProvider,
  listmonkProvider,
  mailchimpHash,
  mailchimpProvider,
  ProviderError,
  resendProvider,
} from './providers.ts';
import { confirmExpiry, confirmToken, sameSecret, unsubscribeToken, verifyConfirmToken, verifyUnsubscribeToken } from './tokens.ts';

const SECRET = 'test-secret';

describe('newsletterConfig', () => {
  it('defaults: no provider, a token key derived from APP_KEYS, EMAIL_FROM', () => {
    const config = newsletterConfig({ APP_KEYS: 'a,b', EMAIL_FROM: 'CMS <no-reply@example.com>' });
    assert.equal(config.provider, 'none');
    assert.equal(config.tokenSecret.length, 64);
    assert.notEqual(config.tokenSecret, 'a,b');
    assert.equal(config.from, 'CMS <no-reply@example.com>');
    assert.equal(config.confirmTtlSeconds, 48 * 3600);
    assert.equal(config.pendingRetentionDays, 30);
    assert.equal(config.cron, true);
  });

  it('NEWSLETTER_FROM and NEWSLETTER_TOKEN_SECRET win', () => {
    const config = newsletterConfig({ APP_KEYS: 'a', EMAIL_FROM: 'x@example.com', NEWSLETTER_FROM: 'news@example.com', NEWSLETTER_TOKEN_SECRET: 's3' });
    assert.equal(config.from, 'news@example.com');
    assert.equal(config.tokenSecret, 's3');
  });

  it('refuses an unknown provider and a provider without its keys', () => {
    assert.throws(() => newsletterConfig({ APP_KEYS: 'a', NEWSLETTER_PROVIDER: 'sendgrid' }), /NEWSLETTER_PROVIDER must be one of/);
    assert.throws(() => newsletterConfig({ APP_KEYS: 'a', NEWSLETTER_WEBHOOK_SECRET: 'short' }), /NEWSLETTER_WEBHOOK_SECRET must be at least 24/);
    assert.throws(() => newsletterConfig({ APP_KEYS: 'a', NEWSLETTER_PROVIDER: 'brevo' }), /NEWSLETTER_BREVO_API_KEY/);
    assert.throws(
      () => newsletterConfig({ APP_KEYS: 'a', NEWSLETTER_PROVIDER: 'listmonk', NEWSLETTER_LISTMONK_URL: 'http://l', NEWSLETTER_LISTMONK_USER: 'u', NEWSLETTER_LISTMONK_TOKEN: 't', NEWSLETTER_LISTMONK_LIST_ID: 'x' }),
      /list id/,
    );
  });

  it('Mailchimp reads its data center from the key', () => {
    const config = newsletterConfig({ APP_KEYS: 'a', NEWSLETTER_PROVIDER: 'mailchimp', NEWSLETTER_MAILCHIMP_API_KEY: 'abc-us21', NEWSLETTER_MAILCHIMP_LIST_ID: 'L1' });
    assert.equal(config.mailchimp?.baseUrl, 'https://us21.api.mailchimp.com/3.0');
  });
});

describe('tokens', () => {
  const requestedAt = new Date('2026-12-01T10:00:00Z');
  const expires = confirmExpiry(requestedAt, 48 * 3600);

  it('a confirm token verifies until it expires', () => {
    const token = confirmToken(SECRET, 'doc123', expires);
    assert.deepEqual(verifyConfirmToken(SECRET, token, requestedAt.getTime() + 3600_000), { ok: true, value: { documentId: 'doc123', expires } });
    assert.deepEqual(verifyConfirmToken(SECRET, token, requestedAt.getTime() + 49 * 3600_000), { ok: false, reason: 'expired' });
  });

  it('a tampered, foreign or malformed token is invalid', () => {
    const token = confirmToken(SECRET, 'doc123', expires);
    const now = requestedAt.getTime();
    assert.equal(verifyConfirmToken(SECRET, token.replace('doc123', 'doc124'), now).ok, false);
    assert.equal(verifyConfirmToken(SECRET, token.replace(`.${expires}.`, `.${expires + 999999}.`), now).ok, false);
    assert.equal(verifyConfirmToken('other-secret', token, now).ok, false);
    assert.equal(verifyConfirmToken(SECRET, 'garbage', now).ok, false);
    // An unsubscribe token is not a confirm token, and the other way round.
    assert.equal(verifyConfirmToken(SECRET, unsubscribeToken(SECRET, 'doc123'), now).ok, false);
    assert.equal(verifyUnsubscribeToken(SECRET, token).ok, false);
  });

  it('an unsubscribe token never expires and is tied to its subscriber', () => {
    const token = unsubscribeToken(SECRET, 'doc123');
    assert.deepEqual(verifyUnsubscribeToken(SECRET, token), { ok: true, value: { documentId: 'doc123' } });
    assert.deepEqual(verifyUnsubscribeToken(SECRET, token.replace('doc123', 'doc999')), { ok: false, reason: 'invalid' });
  });

  it('sameSecret', () => {
    assert.equal(sameSecret('abc', 'abc'), true);
    assert.equal(sameSecret('abd', 'abc'), false);
    assert.equal(sameSecret('', 'abc'), false);
    assert.equal(sameSecret('abc', undefined), false);
  });
});

describe('emails', () => {
  const links = newsletterLinks('https://example.com/', '/fr', { confirm: 'c.tok', unsubscribe: 'u.tok' });

  it('links go to the site, localized, and one-click to the site API', () => {
    assert.equal(links.confirm, 'https://example.com/fr/newsletter/confirm?token=c.tok');
    assert.equal(links.unsubscribePage, 'https://example.com/fr/newsletter/unsubscribe?token=u.tok');
    assert.equal(links.unsubscribeOneClick, 'https://example.com/api/newsletter/unsubscribe?token=u.tok');
  });

  it('confirmation in French and English, with RFC 8058 headers', () => {
    const fr = confirmationEmail('fr', links, 48 * 3600);
    assert.match(fr.subject, /Confirmez/);
    assert.match(fr.text, /48 heures/);
    assert.ok(fr.html.includes('href="https://example.com/fr/newsletter/confirm?token=c.tok"'));
    assert.deepEqual(fr.headers, {
      'List-Unsubscribe': '<https://example.com/api/newsletter/unsubscribe?token=u.tok>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    assert.match(confirmationEmail('uk', links, 3600).subject, /Confirm your newsletter subscription/);
    assert.equal(emailLocale('fr-CA'), 'fr');
    assert.equal(emailLocale(null), 'en');
  });

  it('welcome carries the unsubscribe link and headers', () => {
    const mail = welcomeEmail('en', links);
    assert.ok(mail.text.includes(links.unsubscribePage));
    assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  });
});

// ─── Providers ────────────────────────────────────────────────────────────────

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fetch that records calls and answers from `answers` in order. */
function mockFetch(answers: Array<{ status: number; body?: unknown }>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit = {}) => {
    calls.push({
      method: init.method ?? 'GET',
      url,
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const answer = answers.shift() ?? { status: 200, body: {} };
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status });
  }) as unknown as typeof fetch;
  return { calls, impl };
}

describe('Brevo', () => {
  const config = { apiKey: 'xkeysib-1', listId: 7, baseUrl: 'https://api.brevo.com/v3' };

  it('subscribes with POST /contacts on the list (updateEnabled), the key in api-key', async () => {
    const { calls, impl } = mockFetch([{ status: 201, body: { id: 42 } }]);
    const result = await brevoProvider(config, impl).sync({ email: 'ada@example.com', locale: 'fr', status: 'subscribed' });
    assert.deepEqual(result, { providerId: '42' });
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/contacts');
    assert.equal(calls[0].headers['api-key'], 'xkeysib-1');
    assert.deepEqual(calls[0].body, { email: 'ada@example.com', listIds: [7], updateEnabled: true, attributes: { LOCALE: 'fr' } });
  });

  it('unsubscribes by unlinking the list; an unknown contact is fine', async () => {
    const { calls, impl } = mockFetch([{ status: 404, body: { code: 'document_not_found' } }]);
    await brevoProvider(config, impl).sync({ email: 'a+b@example.com', status: 'unsubscribed', providerId: '42' });
    assert.equal(calls[0].method, 'PUT');
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/contacts/a%2Bb%40example.com');
    assert.deepEqual(calls[0].body, { unlinkListIds: [7] });
  });

  it('deletes the contact (GDPR)', async () => {
    const { calls, impl } = mockFetch([{ status: 204 }]);
    await brevoProvider(config, impl).remove({ email: 'ada@example.com' });
    assert.equal(calls[0].method, 'DELETE');
  });

  it('5xx and 429 are retryable, other 4xx are not', async () => {
    await assert.rejects(brevoProvider(config, mockFetch([{ status: 503 }]).impl).sync({ email: 'a@example.com', status: 'subscribed' }), (error: ProviderError) => error.retryable && error.status === 503);
    await assert.rejects(brevoProvider(config, mockFetch([{ status: 429 }]).impl).sync({ email: 'a@example.com', status: 'subscribed' }), (error: ProviderError) => error.retryable);
    await assert.rejects(
      brevoProvider(config, mockFetch([{ status: 400, body: { message: 'Invalid email' } }]).impl).sync({ email: 'a@example.com', status: 'subscribed' }),
      (error: ProviderError) => !error.retryable && /Invalid email/.test(error.message),
    );
  });

  it('reads unsubscribe and bounce webhooks', () => {
    const provider = brevoProvider(config);
    assert.deepEqual(provider.parseWebhook({ event: 'unsubscribed', email: 'Ada@Example.com' }), [{ email: 'ada@example.com', event: 'unsubscribed' }]);
    assert.deepEqual(provider.parseWebhook([{ event: 'hard_bounce', email: 'b@example.com' }, { event: 'opened', email: 'c@example.com' }]), [
      { email: 'b@example.com', event: 'bounced' },
    ]);
  });
});

describe('listmonk', () => {
  const config = { url: 'https://lists.example.com', username: 'cms', token: 'tok', listId: 3 };

  it('creates a new subscriber, preconfirmed on the list, with an API token', async () => {
    const { calls, impl } = mockFetch([{ status: 200, body: { data: { id: 11 } } }]);
    const result = await listmonkProvider(config, impl).sync({ email: 'ada@example.com', locale: 'en', status: 'subscribed' });
    assert.deepEqual(result, { providerId: '11' });
    assert.equal(calls[0].url, 'https://lists.example.com/api/subscribers');
    assert.equal(calls[0].headers.authorization, 'token cms:tok');
    assert.deepEqual(calls[0].body, {
      email: 'ada@example.com',
      name: 'ada',
      status: 'enabled',
      lists: [3],
      preconfirm_subscriptions: true,
      attribs: { locale: 'en' },
    });
  });

  it('an existing address (409) is found and added to the list', async () => {
    const { calls, impl } = mockFetch([
      { status: 409, body: { message: 'E-mail already exists.' } },
      { status: 200, body: { data: { results: [{ id: 5 }] } } },
      { status: 200, body: { data: true } },
    ]);
    const result = await listmonkProvider(config, impl).sync({ email: "o'hara@example.com", status: 'subscribed' });
    assert.deepEqual(result, { providerId: '5' });
    assert.equal(decodeURIComponent(new URL(calls[1].url).searchParams.get('query')!), "subscribers.email = 'o''hara@example.com'");
    assert.equal(calls[2].method, 'PUT');
    assert.equal(calls[2].url, 'https://lists.example.com/api/subscribers/lists');
    assert.deepEqual(calls[2].body, { ids: [5], action: 'add', target_list_ids: [3], status: 'confirmed' });
  });

  it('unsubscribes from the list by id, deletes by id', async () => {
    const { calls, impl } = mockFetch([{ status: 200, body: { data: true } }, { status: 200, body: { data: true } }]);
    const provider = listmonkProvider(config, impl);
    await provider.sync({ email: 'ada@example.com', status: 'unsubscribed', providerId: '11' });
    assert.deepEqual(calls[0].body, { ids: [11], action: 'unsubscribe', target_list_ids: [3] });
    await provider.remove({ email: 'ada@example.com', providerId: '11' });
    assert.equal(calls[1].method, 'DELETE');
    assert.equal(calls[1].url, 'https://lists.example.com/api/subscribers/11');
  });

  it('nothing to unsubscribe when listmonk does not know the address', async () => {
    const { calls, impl } = mockFetch([{ status: 200, body: { data: { results: [] } } }]);
    assert.deepEqual(await listmonkProvider(config, impl).sync({ email: 'x@example.com', status: 'unsubscribed' }), { providerId: null });
    assert.equal(calls.length, 1);
  });
});

describe('Mailchimp and Resend', () => {
  it('Mailchimp PUTs the member by the MD5 of the lowercase address', async () => {
    const { calls, impl } = mockFetch([{ status: 200, body: { id: 'x' } }]);
    const config = { apiKey: 'k-us21', listId: 'L1', baseUrl: 'https://us21.api.mailchimp.com/3.0' };
    await mailchimpProvider(config, impl).sync({ email: 'Ada@Example.com', status: 'unsubscribed' });
    const hash = crypto.createHash('md5').update('ada@example.com').digest('hex');
    assert.equal(mailchimpHash('Ada@Example.com'), hash);
    assert.equal(calls[0].method, 'PUT');
    assert.equal(calls[0].url, `https://us21.api.mailchimp.com/3.0/lists/L1/members/${hash}`);
    assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from('cms:k-us21').toString('base64')}`);
    assert.deepEqual(calls[0].body, { email_address: 'Ada@Example.com', status_if_new: 'unsubscribed', status: 'unsubscribed' });
    assert.deepEqual(mailchimpProvider(config).parseWebhook({ type: 'cleaned', data: { email: 'b@example.com' } }), [{ email: 'b@example.com', event: 'bounced' }]);
  });

  it('Resend creates the audience contact, PATCHes to unsubscribe', async () => {
    const { calls, impl } = mockFetch([{ status: 201, body: { id: 'c1' } }, { status: 200, body: {} }]);
    const provider = resendProvider({ apiKey: 're_1', audienceId: 'aud', baseUrl: 'https://api.resend.com' }, impl);
    assert.deepEqual(await provider.sync({ email: 'ada@example.com', status: 'subscribed' }), { providerId: 'c1' });
    await provider.sync({ email: 'ada@example.com', status: 'unsubscribed', providerId: 'c1' });
    assert.equal(calls[0].url, 'https://api.resend.com/audiences/aud/contacts');
    assert.equal(calls[1].method, 'PATCH');
    assert.deepEqual(calls[1].body, { unsubscribed: true });
    assert.deepEqual(provider.parseWebhook({ type: 'email.bounced', data: { to: ['b@example.com'] } }), [{ email: 'b@example.com', event: 'bounced' }]);
  });

  it('createProvider: none is null', () => {
    assert.equal(createProvider(newsletterConfig({ APP_KEYS: 'a' })), null);
  });
});

describe('backoffSeconds', () => {
  it('doubles from the base, capped, with at most 10% jitter', () => {
    const none = () => 0;
    assert.deepEqual([1, 2, 3, 4].map((n) => backoffSeconds(n, 60, 3600, none)), [60, 120, 240, 480]);
    assert.equal(backoffSeconds(20, 60, 3600, none), 3600);
    assert.equal(backoffSeconds(1, 60, 3600, () => 0.999), 66);
  });
});
