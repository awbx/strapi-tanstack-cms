/**
 * The newsletter (src/api/newsletter-subscriber): sign-up with double opt-in,
 * confirm and unsubscribe links, rate limits and enumeration-safe answers,
 * the profile switch and the migration of profile opt-ins, the provider sync
 * queue with backoff, provider webhooks, the purge of unconfirmed sign-ups
 * and the GDPR delete. Emails are caught by replacing the email service's
 * send; the provider's API by a fetch stub (Strapi runs in this process).
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const UID = 'api::newsletter-subscriber.newsletter-subscriber';
const USER = 'plugin::users-permissions.user';
const SECRET = 'test-newsletter-secret';
const CLIENT = 'http://client.test';
const HOOK_SECRET = 'hook-secret-0123456789abcdefghij';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let baseConfig: Record<string, unknown>;

interface SentMail {
  to: string;
  from?: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}
let sent: SentMail[] = [];

/** Requests to the fake provider (https://brevo.test), and its next answers. */
let providerCalls: Array<{ method: string; url: string; body: unknown }> = [];
let providerAnswers: Array<{ status: number; body?: unknown }> = [];
const realFetch = globalThis.fetch;

let seq = 0;
const nextIp = () => `203.0.113.${(seq += 1) % 250}`;
const uniqueEmail = (prefix = 'reader') => `${prefix}${Date.now().toString(36)}${(seq += 1)}@Example.com`;

const signUp = (body: Record<string, unknown>, ip = nextIp()) =>
  fetch(`${app.url}/api/newsletter/subscribe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ elapsedMs: 5000, website: '', source: 'footer', ...body }),
  });

/** The confirm page's button: POST /api/newsletter/confirm { token }. */
const confirmLink = (token: string) =>
  fetch(`${app.url}/api/newsletter/confirm`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
const json = async (res: Response) => ((await res.json()) as any); // eslint-disable-line @typescript-eslint/no-explicit-any
const service = () => app.strapi.service(UID);
const find = (email: string) => app.strapi.db.query(UID).findOne({ where: { email: email.toLowerCase() } });
const setConfig = (overrides: Record<string, unknown>) => app.strapi.config.set('newsletter', { ...baseConfig, ...overrides });
const withBrevo = (overrides: Record<string, unknown> = {}) =>
  setConfig({ provider: 'brevo', brevo: { apiKey: 'k', listId: 7, baseUrl: 'https://brevo.test/v3' }, ...overrides });

async function waitFor<T>(check: () => Promise<T> | T, ms = 2000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value || Date.now() > until) return value;
    await new Promise((r) => setTimeout(r, 20));
  }
}

const mailsTo = (email: string) => sent.filter((mail) => mail.to === email.toLowerCase());
const tokenIn = (mail: SentMail, page: 'confirm' | 'unsubscribe') => {
  const match = new RegExp(`/newsletter/${page}\\?token=([^\\s"&<]+)`).exec(mail.text);
  assert.ok(match, `a ${page} link in the email`);
  return decodeURIComponent(match[1]);
};

/** Signs `email` up and confirms it; answers the subscriber and its unsubscribe token. */
async function subscribed(email = uniqueEmail()) {
  assert.equal((await signUp({ email })).status, 200);
  const mail = await waitFor(() => mailsTo(email)[0]);
  const res = await confirmLink(tokenIn(mail, 'confirm'));
  assert.equal(res.status, 200);
  return { email: email.toLowerCase(), unsubscribe: tokenIn(mail, 'unsubscribe'), record: await find(email) };
}

before(async () => {
  app = await startStrapi({
    env: {
      IS_PROXIED: 'true',
      CLIENT_URL: CLIENT,
      NEWSLETTER_TOKEN_SECRET: SECRET,
      NEWSLETTER_CRON: 'false',
      NEWSLETTER_WEBHOOK_SECRET: HOOK_SECRET,
      NEWSLETTER_FROM: 'News <news@example.com>',
      NEWSLETTER_RATE_LIMIT_ATTEMPTS_MAX: '1000',
      NEWSLETTER_RATE_LIMIT_IP_MAX: '1000',
    },
    beforeListen(strapi) {
      strapi.plugin('email').service('email').send = async (mail: SentMail) => {
        sent.push(mail);
      };
    },
  });
  api = client(app.url);
  baseConfig = { ...app.strapi.config.get('newsletter') };
  await app.strapi.db.query('plugin::i18n.locale').create({ data: { code: 'fr', name: 'French (fr)' } });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith('https://brevo.test/')) return realFetch(input, init);
    providerCalls.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = providerAnswers.shift() ?? { status: 201, body: { id: 99 } };
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status });
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
});

beforeEach(() => {
  sent = [];
  providerCalls = [];
  providerAnswers = [];
  setConfig({});
});

describe('POST /api/newsletter/subscribe', () => {
  it('stores a pending sign-up and emails a localized confirmation with List-Unsubscribe headers', async () => {
    const email = uniqueEmail();
    const res = await signUp({ email, locale: 'fr', consentText: 'Je veux la newsletter' });
    assert.equal(res.status, 200);
    const body = await json(res);
    assert.equal(body.data.ok, true);

    const record = await find(email);
    assert.equal(record.email, email.toLowerCase());
    assert.equal(record.subscriptionStatus, 'pending');
    assert.equal(record.source, 'footer');
    assert.equal(record.preferredLocale, 'fr');
    assert.equal(record.consentText, 'Je veux la newsletter');
    assert.equal(record.consentVersion, '1');
    assert.match(record.ipHash, /^[0-9a-f]{64}$/);
    assert.ok(record.requestedAt);

    const [mail] = await waitFor(() => mailsTo(email).length && mailsTo(email));
    assert.equal(mail.from, 'News <news@example.com>');
    assert.match(mail.subject, /Confirmez/);
    assert.ok(mail.text.includes(`${CLIENT}/fr/newsletter/confirm?token=`));
    assert.match(mail.headers!['List-Unsubscribe'], new RegExp(`^<${CLIENT}/api/newsletter/unsubscribe\\?token=u\\.`));
    assert.equal(mail.headers!['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  });

  it('answers the same whatever the address: new, pending, subscribed', async () => {
    const fresh = await signUp({ email: uniqueEmail() });
    const { email } = await subscribed();
    sent = [];
    const again = await signUp({ email });
    assert.deepEqual(await json(again), await json(fresh));
    assert.equal(again.status, 200);
    // Already subscribed: nothing sent, nothing changed.
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(mailsTo(email).length, 0);
    assert.equal((await find(email)).subscriptionStatus, 'subscribed');
  });

  it('one confirmation per address per cooldown, the same answer', async () => {
    const email = uniqueEmail();
    await signUp({ email });
    await waitFor(() => mailsTo(email).length);
    const second = await signUp({ email });
    assert.equal(second.status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(mailsTo(email).length, 1);
  });

  it('drops bots (honeypot, too fast) with the same answer and nothing stored', async () => {
    const trap = uniqueEmail('bot');
    const fast = uniqueEmail('bot');
    const a = await signUp({ email: trap, website: 'http://spam.example' });
    const b = await signUp({ email: fast, elapsedMs: 200 });
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(await find(trap), null);
    assert.equal(await find(fast), null);
    assert.equal(sent.length, 0);
  });

  it('validates the body', async () => {
    const res = await signUp({ email: 'not-an-email' });
    assert.equal(res.status, 400);
    const paths = (await json(res)).error.details.errors.map((e: { path: string[] }) => e.path.join('.'));
    assert.deepEqual(paths, ['email']);
    assert.equal((await signUp({ email: uniqueEmail(), source: 'admin' })).status, 400);
  });

  it('limits sign-ups per IP: 429 with Retry-After', async () => {
    setConfig({ rateLimit: { ...(baseConfig.rateLimit as object), ip: { max: 2, window: 600 } } });
    const ip = '198.18.0.7';
    assert.equal((await signUp({ email: uniqueEmail() }, ip)).status, 200);
    assert.equal((await signUp({ email: uniqueEmail() }, ip)).status, 200);
    const third = await signUp({ email: uniqueEmail() }, ip);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    assert.equal((await signUp({ email: uniqueEmail() }, '198.18.0.8')).status, 200);
  });
});

describe('POST /api/newsletter/confirm', () => {
  it('opening the link (a GET, as mail scanners do) confirms nothing', async () => {
    const email = uniqueEmail();
    await signUp({ email });
    const token = tokenIn(await waitFor(() => mailsTo(email)[0]), 'confirm');
    const opened = await fetch(`${app.url}/api/newsletter/confirm?token=${encodeURIComponent(token)}`);
    assert.ok([404, 405].includes(opened.status), String(opened.status));
    assert.equal((await find(email)).subscriptionStatus, 'pending');
    assert.equal((await confirmLink(token)).status, 200);
    assert.equal((await find(email)).subscriptionStatus, 'subscribed');
  });

  it('a valid link subscribes (idempotent); a tampered one is refused', async () => {
    const email = uniqueEmail();
    await signUp({ email });
    const mail = await waitFor(() => mailsTo(email)[0]);
    const token = tokenIn(mail, 'confirm');

    const tampered = await confirmLink(token.slice(0, -2) + 'xx');
    assert.equal(tampered.status, 400);
    assert.equal((await json(tampered)).error.details.reason, 'invalid');

    const ok = await confirmLink(token);
    assert.equal(ok.status, 200);
    assert.deepEqual(await json(ok), { data: { status: 'subscribed' } });
    const record = await find(email);
    assert.equal(record.subscriptionStatus, 'subscribed');
    assert.ok(record.confirmedAt);
    // No provider: nothing queued.
    assert.equal(record.syncPending, false);

    assert.equal((await confirmLink(token)).status, 200);
  });

  it('an expired link is refused with reason expired', async () => {
    const email = uniqueEmail();
    await signUp({ email });
    const record = await find(email);
    const { confirmToken } = app.requireDist('src/utils/newsletter/tokens.js');
    const token = confirmToken(SECRET, record.documentId, Date.now() - 60_000);
    const res = await confirmLink(token);
    assert.equal(res.status, 400);
    assert.equal((await json(res)).error.details.reason, 'expired');
    assert.equal((await find(email)).subscriptionStatus, 'pending');
  });

  it('only the latest sign-up confirms: an older link is retired', async () => {
    const email = uniqueEmail();
    await signUp({ email });
    const old = tokenIn(await waitFor(() => mailsTo(email)[0]), 'confirm');
    // A later sign-up (past the cooldown) sends a new link.
    await app.strapi.db.query(UID).update({ where: { email: email.toLowerCase() }, data: { requestedAt: new Date(Date.now() - 3600_000) } });
    await signUp({ email });
    await waitFor(() => mailsTo(email).length === 2);
    assert.equal((await confirmLink(old)).status, 400);
    const latest = tokenIn(mailsTo(email)[1], 'confirm');
    assert.equal((await confirmLink(latest)).status, 200);
  });

  it('sends the welcome email when NEWSLETTER_SEND_WELCOME is on', async () => {
    setConfig({ sendWelcome: true });
    const { email } = await subscribed();
    const welcome = await waitFor(() => mailsTo(email).find((mail) => /Welcome/.test(mail.subject)));
    assert.ok(welcome);
    assert.equal(welcome.headers!['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  });
});

describe('unsubscribe', () => {
  it('GET checks the link and changes nothing; a browser is sent to the site page', async () => {
    const { email, unsubscribe } = await subscribed();
    const check = await fetch(`${app.url}/api/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribe)}`);
    assert.equal(check.status, 200);
    assert.deepEqual(await json(check), { data: { valid: true, status: 'subscribed' } });

    const browser = await fetch(`${app.url}/api/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribe)}`, {
      headers: { accept: 'text/html,application/xhtml+xml' },
      redirect: 'manual',
    });
    assert.equal(browser.status, 303);
    assert.equal(browser.headers.get('location'), `${CLIENT}/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribe)}`);
    assert.equal((await find(email)).subscriptionStatus, 'subscribed');

    const bad = await fetch(`${app.url}/api/newsletter/unsubscribe?token=u.nobody.xxxxxxxxxxxxxxxx`);
    assert.equal(bad.status, 400);
  });

  it('POST with the token unsubscribes (idempotent)', async () => {
    const { email, unsubscribe } = await subscribed();
    const res = await api.post('/api/newsletter/unsubscribe', { token: unsubscribe });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { data: { status: 'unsubscribed' } });
    const record = await find(email);
    assert.equal(record.subscriptionStatus, 'unsubscribed');
    assert.ok(record.unsubscribedAt);
    assert.equal((await api.post('/api/newsletter/unsubscribe', { token: unsubscribe })).status, 200);
  });

  it('RFC 8058 one-click: form body List-Unsubscribe=One-Click, token in the URL', async () => {
    const { email, unsubscribe } = await subscribed();
    const res = await fetch(`${app.url}/api/newsletter/unsubscribe?token=${encodeURIComponent(unsubscribe)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    });
    assert.equal(res.status, 200);
    assert.equal((await find(email)).subscriptionStatus, 'unsubscribed');
  });

  it('signing up again after unsubscribing keeps the opt-out until the new link is confirmed', async () => {
    const { email, unsubscribe } = await subscribed();
    const firstLink = await waitFor(() => mailsTo(email)[0]);
    await api.post('/api/newsletter/unsubscribe', { token: unsubscribe });
    const optedOut = await find(email);
    sent = [];
    // Past the cooldown of the first sign-up.
    await app.strapi.db.query(UID).update({ where: { id: optedOut.id }, data: { requestedAt: new Date(Date.now() - 3600_000) } });
    assert.equal((await signUp({ email })).status, 200);
    const mail = await waitFor(() => mailsTo(email)[0]);
    assert.ok(mail, 'a confirmation is sent');
    let record = await find(email);
    assert.equal(record.subscriptionStatus, 'unsubscribed', 'still opted out');
    assert.equal(new Date(record.unsubscribedAt).getTime(), new Date(optedOut.unsubscribedAt).getTime());
    // A confirmation link from before the unsubscribe stays retired.
    assert.equal((await confirmLink(tokenIn(firstLink, 'confirm'))).status, 400);
    // The new one subscribes again.
    assert.equal((await confirmLink(tokenIn(mail, 'confirm'))).status, 200);
    record = await find(email);
    assert.equal(record.subscriptionStatus, 'subscribed');
  });

  it('a bounced address stays suppressed: no email, no change', async () => {
    const email = uniqueEmail('bounced').toLowerCase();
    await app.strapi.db.query(UID).create({ data: { email, subscriptionStatus: 'bounced', source: 'footer', unsubscribedAt: new Date() } });
    assert.equal((await signUp({ email })).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(mailsTo(email).length, 0);
    assert.equal((await find(email)).subscriptionStatus, 'bounced');
  });

  it('answers before the confirmation email is sent', async () => {
    const mailer = app.strapi.plugin('email').service('email');
    const original = mailer.send;
    mailer.send = async (mail: SentMail) => {
      await new Promise((r) => setTimeout(r, 1500));
      sent.push(mail);
    };
    try {
      const email = uniqueEmail();
      const started = Date.now();
      assert.equal((await signUp({ email })).status, 200);
      assert.ok(Date.now() - started < 1000, `answered in ${Date.now() - started} ms`);
      assert.ok(await waitFor(() => mailsTo(email).length, 4000));
    } finally {
      mailer.send = original;
    }
  });

  it('logs a failed email with the document id, never the address', async () => {
    const mailer = app.strapi.plugin('email').service('email');
    const original = mailer.send;
    const errors: string[] = [];
    const logError = app.strapi.log.error;
    const email = uniqueEmail('smtp').toLowerCase();
    mailer.send = async () => {
      throw new Error(`550 5.1.1 <${email}>: Recipient address rejected`);
    };
    app.strapi.log.error = (message: string) => {
      errors.push(String(message));
    };
    try {
      assert.equal((await signUp({ email })).status, 200);
      await waitFor(() => errors.length);
    } finally {
      mailer.send = original;
      app.strapi.log.error = logError;
    }
    const record = await find(email);
    assert.ok(errors.some((line) => line.includes(record.documentId)), errors.join('\n'));
    assert.ok(!errors.join('\n').includes(email.split('@')[0]), errors.join('\n'));
  });
});

describe('signed-in users', () => {
  const createUser = (data: Record<string, unknown>) =>
    app.strapi.db.query(USER).create({ data: { username: `u${Date.now().toString(36)}${(seq += 1)}`, provider: 'local', ...data } });
  const userById = (id: number) => app.strapi.db.query(USER).findOne({ where: { id } });

  it('the profile switch subscribes a confirmed address at once and unsubscribes it', async () => {
    const email = uniqueEmail('member').toLowerCase();
    assert.equal((await api.post('/api/auth/magic-link/send', { email })).status, 204);
    const link = app.strapi.config.get('plugin::auth-extras').magicLink.sendMagicLink.sent.filter((s: { email: string }) => s.email === email).at(-1);
    const session = await api.post('/api/auth/magic-link/verify', { token: link.token });
    assert.equal(session.status, 200, JSON.stringify(session.body));
    const jwt = session.body.jwt;

    const on = await api.request('PUT', '/api/auth/profile', { body: { newsletter: true }, token: jwt });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.body.user.newsletter, true);
    const record = await find(email);
    assert.equal(record.subscriptionStatus, 'subscribed');
    assert.equal(record.source, 'profile');
    // Confirmed address: no double opt-in email.
    assert.equal(mailsTo(email).filter((mail) => /Confirm/.test(mail.subject)).length, 0);

    const off = await api.request('PUT', '/api/auth/profile', { body: { newsletter: false }, token: jwt });
    assert.equal(off.body.user.newsletter, false);
    assert.equal((await find(email)).subscriptionStatus, 'unsubscribed');
  });

  it('an unconfirmed address gets a confirmation; the user field follows the subscriber', async () => {
    const email = uniqueEmail('unconfirmed').toLowerCase();
    const user = await createUser({ email, confirmed: false, newsletter: true });
    assert.equal(await service().setUserPreference(user, true), true);
    assert.equal((await find(email)).subscriptionStatus, 'pending');
    const mail = await waitFor(() => mailsTo(email)[0]);
    assert.ok(mail);

    // Unsubscribing by link turns the profile switch off.
    await api.post('/api/newsletter/unsubscribe', { token: tokenIn(mail, 'unsubscribe') });
    assert.equal((await userById(user.id)).newsletter, false);
  });

  it('a sign-up by someone else does not turn the user field on', async () => {
    const email = uniqueEmail('member').toLowerCase();
    const user = await createUser({ email, confirmed: true, newsletter: false });
    assert.equal((await signUp({ email })).status, 200);
    assert.equal((await find(email)).subscriptionStatus, 'pending');
    assert.equal((await userById(user.id)).newsletter, false);
  });

  it('the profile switch leaves a bounced address suppressed', async () => {
    const email = uniqueEmail('member').toLowerCase();
    const user = await createUser({ email, confirmed: true, newsletter: false });
    await app.strapi.db.query(UID).create({ data: { email, subscriptionStatus: 'bounced', source: 'footer', unsubscribedAt: new Date() } });
    assert.equal(await service().setUserPreference(user, true), false);
    assert.equal((await find(email)).subscriptionStatus, 'bounced');
  });

  it('confirming by email turns the user field on', async () => {
    const email = uniqueEmail('visitor').toLowerCase();
    const user = await createUser({ email, confirmed: true, newsletter: false });
    await subscribed(email);
    assert.equal((await userById(user.id)).newsletter, true);
  });

  it('migrates profile opt-ins once', async () => {
    const confirmed = await createUser({ email: uniqueEmail('old').toLowerCase(), confirmed: true, newsletter: true });
    const unconfirmed = await createUser({ email: uniqueEmail('old').toLowerCase(), confirmed: false, newsletter: true });
    const phone = await createUser({ email: `${Date.now()}@phone.invalid`, confirmed: true, newsletter: true });
    const created = await service().migrateUserFlags();
    assert.ok(created >= 2);
    assert.equal((await find(confirmed.email)).subscriptionStatus, 'subscribed');
    assert.equal((await find(confirmed.email)).consentVersion, 'migrated');
    assert.equal((await find(unconfirmed.email)).subscriptionStatus, 'pending');
    assert.equal(await find(phone.email), null);
    assert.equal(mailsTo(unconfirmed.email).length, 0, 'no mass mailing at boot');
    assert.equal(await service().migrateUserFlags(), 0);
  });
});

describe('provider sync queue', () => {
  it('a confirm syncs at once to the provider', async () => {
    withBrevo();
    providerAnswers = [{ status: 201, body: { id: 314 } }];
    const { email } = await subscribed();
    const record = await waitFor(async () => {
      const row = await find(email);
      return row.lastSyncedAt ? row : null;
    });
    assert.ok(record);
    assert.equal(record.providerId, '314');
    assert.equal(record.syncPending, false);
    assert.equal(providerCalls[0].method, 'POST');
    assert.deepEqual(providerCalls[0].body, { email, listIds: [7], updateEnabled: true, attributes: { LOCALE: 'en' } });
  });

  it('a failure is kept and retried with backoff; giving up after the last attempt', async () => {
    withBrevo({ sync: { ...(baseConfig.sync as object), maxAttempts: 3 } });
    providerAnswers = [{ status: 503, body: { message: 'down' } }];
    const { email } = await subscribed();
    let row = await waitFor(async () => {
      const r = await find(email);
      return r.syncAttempts === 1 ? r : null;
    });
    assert.ok(row);
    assert.equal(row.syncPending, true);
    assert.match(row.syncError, /503/);
    const firstDelay = new Date(row.nextSyncAt).getTime() - Date.now();
    assert.ok(firstDelay > 30_000 && firstDelay <= 70_000, `first retry in about a minute (${firstDelay} ms)`);

    // Not due yet: the cron leaves it.
    providerCalls = [];
    await service().processQueue(new Date());
    assert.equal(providerCalls.length, 0);

    // Due: fails again (attempt 2, longer delay), then a third time and gives up.
    providerAnswers = [{ status: 500 }];
    await service().processQueue(new Date(Date.now() + 120_000));
    row = await find(email);
    assert.equal(row.syncAttempts, 2);
    assert.ok(new Date(row.nextSyncAt).getTime() - Date.now() > 100_000);
    providerAnswers = [{ status: 500 }];
    await service().processQueue(new Date(Date.now() + 3600_000));
    row = await find(email);
    assert.equal(row.syncPending, false);
    assert.match(row.syncError, /^Gave up after 3 attempts/);
  });

  it('a due retry that succeeds clears the error', async () => {
    withBrevo();
    providerAnswers = [{ status: 429 }];
    const { email } = await subscribed();
    await waitFor(async () => (await find(email)).syncAttempts === 1);
    providerAnswers = [{ status: 201, body: { id: 8 } }];
    const counts = await service().processQueue(new Date(Date.now() + 3600_000));
    assert.ok(counts.synced >= 1);
    const row = await find(email);
    assert.equal(row.syncError, null);
    assert.equal(row.providerId, '8');
  });

  it('keeps addresses out of syncError and the logs', async () => {
    withBrevo();
    const { email } = await subscribed();
    const row0 = await waitFor(async () => (await find(email)).lastSyncedAt);
    assert.ok(row0);
    providerCalls = [];
    providerAnswers = [{ status: 400, body: { message: `Contact ${email} is blacklisted` } }];
    await app.strapi.db.query(UID).update({ where: { email }, data: { subscriptionStatus: 'unsubscribed', unsubscribedAt: new Date() } });
    const row = await waitFor(async () => {
      await service().processQueue(new Date(Date.now() + 3600_000));
      const r = await find(email);
      return r.syncError ? r : null;
    });
    assert.ok(row);
    assert.ok(!row.syncError.includes(email.split('@')[0]), row.syncError);
    assert.ok(!row.syncError.includes(encodeURIComponent(email)), row.syncError);
  });

  it('a 4xx is not retried', async () => {
    withBrevo();
    providerAnswers = [{ status: 400, body: { message: 'Invalid email' } }];
    const { email } = await subscribed();
    const row = await waitFor(async () => {
      const r = await find(email);
      return r.syncError ? r : null;
    });
    assert.equal(row.syncPending, false);
    assert.match(row.syncError, /Gave up after 1 attempt: .*Invalid email/);
  });

  it('an unsubscribe syncs the list removal', async () => {
    withBrevo();
    const { email, unsubscribe } = await subscribed();
    await waitFor(async () => (await find(email)).lastSyncedAt);
    providerCalls = [];
    providerAnswers = [{ status: 204 }];
    await api.post('/api/newsletter/unsubscribe', { token: unsubscribe });
    await waitFor(() => providerCalls.length);
    assert.equal(providerCalls[0].method, 'PUT');
    assert.deepEqual(providerCalls[0].body, { unlinkListIds: [7] });
  });
});

describe('webhooks, purge, delete, export', () => {
  const hook = (body: unknown, secret = HOOK_SECRET) =>
    fetch(`${app.url}/api/newsletter/webhooks/brevo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-secret': secret },
      body: JSON.stringify(body),
    });

  it('provider webhooks need the secret, and mark unsubscribes and bounces', async () => {
    withBrevo();
    const a = await subscribed();
    const b = await subscribed();
    providerCalls = [];
    assert.equal((await hook({ event: 'unsubscribed', email: a.email }, 'wrong')).status, 401);
    assert.equal((await find(a.email)).subscriptionStatus, 'subscribed');

    const res = await hook([{ event: 'unsubscribed', email: a.email }, { event: 'hard_bounce', email: b.email.toUpperCase() }, { event: 'opened', email: b.email }]);
    assert.equal(res.status, 200);
    assert.deepEqual(await json(res), { data: { received: 2, applied: 2 } });
    assert.equal((await find(a.email)).subscriptionStatus, 'unsubscribed');
    assert.equal((await find(b.email)).subscriptionStatus, 'bounced');
    // Nothing sent back to the provider: it already knows.
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(providerCalls.filter((c) => c.method !== 'DELETE').length, 0);
    // Another provider's URL is not this one.
    assert.equal((await fetch(`${app.url}/api/newsletter/webhooks/mailchimp?secret=${HOOK_SECRET}`, { method: 'POST' })).status, 404);
  });

  it('the secret comes in a header; in the URL only for providers that cannot send one', async () => {
    withBrevo();
    const { email } = await subscribed();
    const inUrl = await fetch(`${app.url}/api/newsletter/webhooks/brevo?secret=${HOOK_SECRET}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ event: 'unsubscribed', email }),
    });
    assert.equal(inUrl.status, 401, 'Brevo sends the secret as a header (Authorization: Bearer)');
    const bearer = await fetch(`${app.url}/api/newsletter/webhooks/brevo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${HOOK_SECRET}` },
      body: JSON.stringify({ event: 'unsubscribed', email }),
    });
    assert.equal(bearer.status, 200);
    assert.equal((await find(email)).subscriptionStatus, 'unsubscribed');
  });

  it('the purge deletes unconfirmed sign-ups older than 30 days only', async () => {
    const old = uniqueEmail('old');
    const recent = uniqueEmail('recent');
    await signUp({ email: old });
    await signUp({ email: recent });
    const { email: confirmed } = await subscribed();
    const longAgo = new Date(Date.now() - 31 * 24 * 3600_000);
    await app.strapi.db.query(UID).update({ where: { email: old.toLowerCase() }, data: { requestedAt: longAgo } });
    await app.strapi.db.query(UID).update({ where: { email: confirmed }, data: { requestedAt: longAgo } });
    // A record reset to pending before this fix, with a past opt-out: kept.
    const optedOut = uniqueEmail('optout').toLowerCase();
    await app.strapi.db.query(UID).create({ data: { email: optedOut, subscriptionStatus: 'pending', source: 'footer', requestedAt: longAgo, unsubscribedAt: longAgo } });
    const unsubscribed = uniqueEmail('unsub').toLowerCase();
    await app.strapi.db.query(UID).create({ data: { email: unsubscribed, subscriptionStatus: 'unsubscribed', source: 'footer', requestedAt: longAgo, unsubscribedAt: longAgo } });
    assert.ok((await service().purgePending()) >= 1);
    assert.equal(await find(old), null);
    assert.ok(await find(recent));
    assert.ok(await find(confirmed));
    assert.ok(await find(optedOut), 'a past opt-out is never purged');
    assert.ok(await find(unsubscribed));
  });

  it('deleting a subscriber erases it at the provider (GDPR)', async () => {
    withBrevo();
    const { email, record } = await subscribed();
    await waitFor(async () => (await find(email)).lastSyncedAt);
    providerCalls = [];
    providerAnswers = [{ status: 204 }];
    await app.strapi.documents(UID).delete({ documentId: record.documentId });
    assert.equal(await find(email), null);
    assert.deepEqual(
      providerCalls.map((c) => [c.method, c.url]),
      [['DELETE', `https://brevo.test/v3/contacts/${encodeURIComponent(email)}`]],
    );
  });

  it('CSV export: admins only; one row per subscriber, formulas neutralized', async () => {
    assert.equal((await fetch(`${app.url}/admin/newsletter-subscribers/export.csv`)).status, 401);
    const { email } = await subscribed();
    await app.strapi.db.query(UID).create({ data: { email: `x${Date.now()}@example.com`, subscriptionStatus: 'pending', source: 'admin', consentText: '=HYPERLINK("x")' } });
    const csv: string = await service().exportCsv();
    const [header, ...lines] = csv.trim().split('\r\n');
    assert.equal(header, 'email,status,source,locale,requestedAt,confirmedAt,unsubscribedAt,consentVersion,consentText,providerId,lastSyncedAt,syncError');
    assert.ok(lines.some((line) => line.startsWith(`${email},subscribed,footer,en,`)));
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  });

  it('subscribers are not readable through the Content API', async () => {
    assert.equal((await fetch(`${app.url}/api/newsletter-subscribers`)).status, 404);
  });
});
