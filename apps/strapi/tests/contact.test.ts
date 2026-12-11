/**
 * The contact form (POST /api/contact): storage, the team's email, validation,
 * spam signals, rate limits per IP and per email, the body limit and no
 * public read access. Strapi trusts X-Forwarded-For here (IS_PROXIED), so
 * each test speaks from its own client IP.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const UID = 'api::contact-message.contact-message';
const SALT = 'test-contact-salt';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let baseConfig: Record<string, unknown>;

interface SentMail {
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
}
let sent: SentMail[] = [];
let failEmail = false;

let seq = 0;
const nextIp = () => `198.51.100.${(seq += 1)}`;
const uniqueEmail = () => `sender${Date.now().toString(36)}${(seq += 1)}@Example.com`;

const message = (overrides: Record<string, unknown> = {}) => ({
  name: 'Ada Lovelace',
  email: uniqueEmail(),
  company: 'Analytical Engines',
  subject: 'A demo',
  message: 'Hello, we would like to see Acme with our team.',
  consent: true,
  website: '',
  elapsedMs: 8000,
  pagePath: '/contact',
  pageLocale: 'en',
  ...overrides,
});

const post = (body: unknown, ip = nextIp(), headers: Record<string, string> = {}) =>
  fetch(`${app.url}/api/contact`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, 'user-agent': 'contact-test/1.0', ...headers },
    body: JSON.stringify(body),
  });

const json = async (res: Response) => ((await res.json()) as any); // eslint-disable-line @typescript-eslint/no-explicit-any
const stored = (where: Record<string, unknown>) => app.strapi.db.query(UID).findMany({ where });
/** Emails go out after the answer: wait for them. */
async function waitForMail(count: number) {
  for (let i = 0; i < 50 && sent.length < count; i += 1) await new Promise((r) => setTimeout(r, 20));
  return sent;
}
const setConfig = (overrides: Record<string, unknown>) => app.strapi.config.set('contact', { ...baseConfig, ...overrides });

before(async () => {
  app = await startStrapi({
    env: {
      IS_PROXIED: 'true',
      CONTACT_IP_SALT: SALT,
      CONTACT_TO_EMAIL: 'team@example.com',
      CONTACT_RATE_LIMIT_ATTEMPTS_MAX: '1000',
    },
    beforeListen(strapi) {
      const email = strapi.plugin('email').service('email');
      email.send = async (mail: SentMail) => {
        if (failEmail) throw new Error('SMTP down');
        sent.push(mail);
      };
    },
  });
  api = client(app.url);
  baseConfig = app.strapi.config.get('contact');
});

after(async () => {
  await app?.stop();
});

beforeEach(() => {
  sent = [];
  failEmail = false;
  setConfig({});
});

describe('a valid message', () => {
  it('is stored, answered 200 and emailed to the team', async () => {
    const ip = nextIp();
    const body = message({ email: '  Ada.Lovelace@Example.com ', name: '  Ada Lovelace  ', message: 'Hello <img src=x onerror=alert(1)>, a demo please.' });
    const res = await post(body, ip);
    assert.equal(res.status, 200);
    assert.deepEqual(await json(res), { data: { ok: true } });

    const [row] = await stored({ email: 'ada.lovelace@example.com' });
    assert.ok(row, 'stored with the email trimmed and lower-cased');
    assert.equal(row.name, 'Ada Lovelace');
    assert.equal(row.inboxStatus, 'new');
    assert.equal(row.consent, true);
    assert.equal(row.pagePath, '/contact');
    assert.equal(row.pageLocale, 'en');
    assert.equal(row.userAgent, 'contact-test/1.0');
    assert.equal(row.spamReason, null);

    const [mail] = await waitForMail(1);
    assert.equal(mail.to, 'team@example.com');
    assert.equal(mail.replyTo, 'ada.lovelace@example.com');
    assert.equal(mail.subject, '[Contact] A demo (Ada Lovelace)');
    assert.ok(mail.text.includes(body.message as string));
    assert.ok(!mail.html!.includes('<img') && mail.html!.includes('&lt;img src=x'), 'escaped in the HTML part');
    assert.ok(mail.text.includes(row.documentId), 'links to the message in the admin');
    assert.ok(mail.html?.startsWith('<pre'), 'an explicit, escaped HTML part (the provider would send the text as HTML)');
    assert.equal(sent.length, 1, 'no acknowledgement by default');
  });

  it('keeps a salted hash of the IP, never the IP', async () => {
    const ip = nextIp();
    const email = uniqueEmail();
    assert.equal((await post(message({ email }), ip)).status, 200);
    const [row] = await stored({ email: email.toLowerCase() });
    const expected = crypto.createHmac('sha256', SALT).update(ip).digest('hex');
    assert.equal(row.ipHash, expected);
    assert.ok(!JSON.stringify(row).includes(ip), 'the raw IP is nowhere in the row');
  });

  it('is accepted from a signed-in visitor, and with a token that is not valid', async () => {
    const user = await app.strapi.db.query('plugin::users-permissions.user').create({
      data: { username: `u${(seq += 1)}`, email: uniqueEmail().toLowerCase(), provider: 'local', confirmed: true, blocked: false },
    });
    const jwt = app.strapi.plugin('users-permissions').service('jwt').issue({ id: user.id });
    assert.equal((await post(message(), nextIp(), { authorization: `Bearer ${jwt}` })).status, 200);
    assert.equal((await post(message(), nextIp(), { authorization: 'Bearer not-a-token' })).status, 200);
  });

  it('still counts when the email fails', async () => {
    failEmail = true;
    const email = uniqueEmail();
    assert.equal((await post(message({ email }))).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    const [row] = await stored({ email: email.toLowerCase() });
    assert.equal(row.inboxStatus, 'new');
  });

  it('sends a fixed acknowledgement to the sender only when CONTACT_SEND_ACK is on', async () => {
    setConfig({ sendAck: true });
    const email = uniqueEmail();
    assert.equal((await post(message({ email, name: 'Buy cheap pills at spam.test' }))).status, 200);
    const mails = await waitForMail(2);
    const ack = mails.find((mail) => mail.to === email.toLowerCase());
    assert.ok(ack, 'acknowledgement sent');
    assert.ok(!ack.text.includes('spam.test') && !ack.subject.includes('spam.test'), 'nothing from the form in it');
  });

  it('sends nothing without CONTACT_TO_EMAIL', async () => {
    setConfig({ toEmail: [] });
    assert.equal((await post(message())).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.length, 0);
  });
});

describe('validation', () => {
  it('answers 400 with Strapi field errors', async () => {
    const res = await post({ name: '', email: 'nope', message: 'short', consent: false, elapsedMs: 8000 });
    assert.equal(res.status, 400);
    const body = await json(res);
    assert.equal(body.error.name, 'ValidationError');
    const paths = body.error.details.errors.map((error: { path: string[] }) => error.path.join('.')).sort();
    assert.deepEqual(paths, ['consent', 'email', 'message', 'name']);
    for (const error of body.error.details.errors) {
      assert.equal(typeof error.message, 'string');
      assert.equal(error.name, 'ValidationError');
    }
  });

  it('refuses unknown keys, so a status or an ipHash cannot be set', async () => {
    const res = await post(message({ status: 'answered', ipHash: 'forged' }));
    assert.equal(res.status, 400);
    const body = await json(res);
    assert.deepEqual(body.error.details.errors[0].path, []);
  });

  it('refuses a body over 16 KB before parsing it', async () => {
    const res = await post(message({ message: 'x'.repeat(17 * 1024) }));
    assert.equal(res.status, 413);
    assert.equal((await json(res)).error.status, 413);
  });

  it('stores nothing invalid', async () => {
    const email = uniqueEmail();
    await post(message({ email, consent: false }));
    assert.equal((await stored({ email: email.toLowerCase() })).length, 0);
  });
});

describe('spam signals', () => {
  it('a filled honeypot looks accepted but is stored as spam and not emailed', async () => {
    const email = uniqueEmail();
    const res = await post(message({ email, website: 'https://spam.test' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await json(res), { data: { ok: true } });
    const [row] = await stored({ email: email.toLowerCase() });
    assert.equal(row.inboxStatus, 'spam');
    assert.equal(row.spamReason, 'honeypot');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.length, 0);
  });

  it('a form sent under 3 seconds, or without its timing, is spam', async () => {
    const fast = uniqueEmail();
    assert.equal((await post(message({ email: fast, elapsedMs: 1200 }))).status, 200);
    assert.equal((await stored({ email: fast.toLowerCase() }))[0].spamReason, 'too-fast');

    const untimed = uniqueEmail();
    const { elapsedMs: _, ...withoutTiming } = message({ email: untimed });
    assert.equal((await post(withoutTiming)).status, 200);
    assert.equal((await stored({ email: untimed.toLowerCase() }))[0].spamReason, 'no-timing');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.length, 0);
  });

  it('more than 3 links is spam', async () => {
    const email = uniqueEmail();
    const links = 'https://a.test https://b.test https://c.test https://d.test';
    assert.equal((await post(message({ email, message: `Look: ${links}` }))).status, 200);
    assert.equal((await stored({ email: email.toLowerCase() }))[0].spamReason, 'too-many-links');
  });
});

describe('rate limits', () => {
  it('5 messages per 10 minutes per IP, then 429 with Retry-After', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i += 1) assert.equal((await post(message(), ip)).status, 200, `message ${i + 1}`);
    const res = await post(message(), ip);
    assert.equal(res.status, 429);
    const retryAfter = Number(res.headers.get('retry-after'));
    assert.ok(retryAfter > 590 && retryAfter <= 600, `Retry-After ${retryAfter}`);
    const body = await json(res);
    assert.equal(body.error.name, 'RateLimitError');
    assert.match(body.error.message, /try again in 10 minutes/);
    assert.equal(body.error.details.retryAfter, retryAfter);
    // Another visitor is not affected.
    assert.equal((await post(message())).status, 200);
  });

  it('spam counts too, so a bot cannot hide behind the honeypot', async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i += 1) await post(message({ website: 'x' }), ip);
    assert.equal((await post(message(), ip)).status, 429);
  });

  it('3 messages per hour per email, from any IP', async () => {
    const email = uniqueEmail();
    for (let i = 0; i < 3; i += 1) assert.equal((await post(message({ email }))).status, 200);
    const res = await post(message({ email: email.toUpperCase() }));
    assert.equal(res.status, 429);
    const retryAfter = Number(res.headers.get('retry-after'));
    assert.ok(retryAfter > 3590 && retryAfter <= 3600, `Retry-After ${retryAfter}`);
    assert.match((await json(res)).error.message, /try again in 60 minutes/);
  });

  it('counts in the database, so every replica shares the limit', async () => {
    const ip = nextIp();
    const ipHash = crypto.createHmac('sha256', SALT).update(ip).digest('hex');
    // Messages another replica stored a minute ago.
    for (let i = 0; i < 5; i += 1) {
      await app.strapi.documents(UID).create({
        data: { name: 'Elsewhere', email: uniqueEmail().toLowerCase(), message: 'From another replica', consent: true, ipHash },
      });
    }
    assert.equal((await post(message(), ip)).status, 429);
  });

  it('turns away floods of invalid requests in memory', async () => {
    setConfig({ rateLimit: { ...(baseConfig.rateLimit as object), attempts: { max: 3, window: 600 } } });
    const ip = nextIp();
    for (let i = 0; i < 3; i += 1) assert.equal((await post({ junk: true }, ip)).status, 400);
    const res = await post(message(), ip);
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
  });
});

describe('Turnstile', () => {
  it('needs a valid token when TURNSTILE_SECRET_KEY is set', async () => {
    setConfig({ turnstileSecret: 'turnstile-secret' });
    const realFetch = globalThis.fetch;
    const verified: URLSearchParams[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('https://challenges.cloudflare.com/')) {
        const form = new URLSearchParams(String(init?.body));
        verified.push(form);
        return Response.json({ success: form.get('response') === 'good-token' });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      const ip = nextIp();
      const missing = await post(message(), ip);
      assert.equal(missing.status, 400);
      assert.deepEqual((await json(missing)).error.details.errors[0].path, ['turnstileToken']);
      assert.equal((await post(message({ turnstileToken: 'bad-token' }), ip)).status, 400);
      assert.equal((await post(message({ turnstileToken: 'good-token' }), ip)).status, 200);
      assert.equal(verified.at(-1)?.get('secret'), 'turnstile-secret');
      assert.equal(verified.at(-1)?.get('remoteip'), ip);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('access', () => {
  it('has no public read, update or delete route', async () => {
    const [row] = await app.strapi.db.query(UID).findMany({ limit: 1 });
    assert.ok(row);
    for (const [method, path] of [
      ['GET', '/api/contact-messages'],
      ['GET', `/api/contact-messages/${row.documentId}`],
      ['PUT', `/api/contact-messages/${row.documentId}`],
      ['DELETE', `/api/contact-messages/${row.documentId}`],
      ['POST', '/api/contact-messages'],
      ['GET', '/api/contact'],
    ]) {
      const res = await api.request(method, path, method === 'PUT' || method === 'POST' ? { body: { data: { inboxStatus: 'read' } } } : {});
      assert.ok([404, 405].includes(res.status), `${method} ${path} answered ${res.status}`);
    }
  });

  it('is not in the GraphQL schema either', async () => {
    const types = await api.post('/graphql', { query: '{ type: __type(name: "ContactMessage") { name } page: __type(name: "Page") { name } }' });
    assert.equal(types.status, 200, JSON.stringify(types.body));
    assert.equal(types.body.data.page?.name, 'Page', 'introspection works');
    assert.equal(types.body.data.type, null);
    const res = await api.post('/graphql', { query: '{ contactMessages { documentId email } }' });
    assert.ok(res.status === 400 || (res.body?.errors?.length ?? 0) > 0, JSON.stringify(res.body));
    assert.ok(!JSON.stringify(res.body).includes('@example.com'));
  });
});
