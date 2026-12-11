/**
 * Lead form submissions (POST /api/lead-form-submissions): a custom
 * `auth: false` route like the contact form, not the core `create`. The body
 * is checked with a strict schema, the inbox status is the server's, bots are
 * dropped, and the contact form's rate limits apply per IP and per email.
 * Nothing is readable or writable through the Content API or GraphQL.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

const UID = 'api::lead-form-submission.lead-form-submission';

let app: Awaited<ReturnType<typeof startStrapi>>;
let baseConfig: Record<string, unknown>;

let seq = 0;
const nextIp = () => `192.0.2.${(seq += 1) % 250}`;
const uniqueEmail = () => `lead${Date.now().toString(36)}${(seq += 1)}@Example.com`;

const post = (body: unknown, ip = nextIp(), path = '/api/lead-form-submissions') =>
  fetch(`${app.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  });
const lead = (overrides: Record<string, unknown> = {}) => ({ email: uniqueEmail(), location: 'Home page', website: '', elapsedMs: 5000, ...overrides });
const json = async (res: Response) => ((await res.json()) as any); // eslint-disable-line @typescript-eslint/no-explicit-any
const stored = (email: string) => app.strapi.db.query(UID).findMany({ where: { email: email.toLowerCase() } });
const setConfig = (overrides: Record<string, unknown>) => app.strapi.config.set('contact', { ...baseConfig, ...overrides });

before(async () => {
  app = await startStrapi({ env: { IS_PROXIED: 'true', CONTACT_RATE_LIMIT_ATTEMPTS_MAX: '1000' } });
  baseConfig = app.strapi.config.get('contact');
});

after(async () => {
  await app?.stop();
});

beforeEach(() => setConfig({}));

describe('POST /api/lead-form-submissions', () => {
  it('stores the lead with a server-set inbox status and a keyed IP hash', async () => {
    const body = lead();
    const res = await post(body);
    assert.equal(res.status, 200);
    assert.deepEqual(await json(res), { data: { ok: true } });
    const [row] = await stored(body.email);
    assert.equal(row.email, body.email.toLowerCase());
    assert.equal(row.location, 'Home page');
    assert.equal(row.inboxStatus, null);
    assert.match(row.ipHash, /^[0-9a-f]{64}$/);
  });

  it('refuses unknown keys: the inbox status cannot be set, nor the core `data` shape used', async () => {
    const email = uniqueEmail();
    const withStatus = await post(lead({ email, inboxStatus: 'contacted' }));
    assert.equal(withStatus.status, 400);
    const core = await post({ data: { email, inboxStatus: 'contacted' } });
    assert.equal(core.status, 400);
    assert.equal((await stored(email)).length, 0);
  });

  it('validates the email (format, at most 254 characters)', async () => {
    const bad = await post(lead({ email: 'not-an-email' }));
    assert.equal(bad.status, 400);
    const paths = (await json(bad)).error.details.errors.map((e: { path: string[] }) => e.path.join('.'));
    assert.deepEqual(paths, ['email']);
    assert.equal((await post(lead({ email: `${'a'.repeat(250)}@example.com` }))).status, 400);
  });

  it('drops bots (honeypot, too fast) with the same answer and nothing stored', async () => {
    const trap = uniqueEmail();
    const fast = uniqueEmail();
    const a = await post(lead({ email: trap, website: 'http://spam.example' }));
    const b = await post(lead({ email: fast, elapsedMs: 100 }));
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.deepEqual(await json(a), { data: { ok: true } });
    assert.equal((await stored(trap)).length, 0);
    assert.equal((await stored(fast)).length, 0);
  });

  it('limits leads per IP and per email: 429 with Retry-After', async () => {
    setConfig({ rateLimit: { ...(baseConfig.rateLimit as object), ip: { max: 2, window: 600 }, email: { max: 1, window: 3600 } } });
    const ip = '198.18.1.7';
    assert.equal((await post(lead(), ip)).status, 200);
    assert.equal((await post(lead(), ip)).status, 200);
    const third = await post(lead(), ip);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);

    const email = uniqueEmail();
    assert.equal((await post(lead({ email }))).status, 200);
    assert.equal((await post(lead({ email: email.toUpperCase() }))).status, 429);
  });

  it('needs a valid Turnstile token when TURNSTILE_SECRET_KEY is set', async () => {
    setConfig({ turnstileSecret: 'secret' });
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith('https://challenges.cloudflare.com/')) {
        const token = new URLSearchParams(String(init?.body)).get('response');
        return new Response(JSON.stringify({ success: token === 'good' }));
      }
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      assert.equal((await post(lead())).status, 400);
      assert.equal((await post(lead({ turnstileToken: 'bad' }))).status, 400);
      assert.equal((await post(lead({ turnstileToken: 'good' }))).status, 200);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('has no public read, update or delete route, and no GraphQL type', async () => {
    // No route but the POST: 404, or 405 where a path matches another method.
    for (const [method, path] of [['GET', ''], ['GET', '/x'], ['PUT', '/x'], ['DELETE', '/x']]) {
      const { status } = await fetch(`${app.url}/api/lead-form-submissions${path}`, { method });
      assert.ok([404, 405].includes(status), `${method} ${path}: ${status}`);
    }
    const gql = await fetch(`${app.url}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: 'mutation { createLeadFormSubmission(data: { email: "x@example.com" }) { documentId } }' }),
    });
    const body = await json(gql);
    assert.ok(body.errors?.length, 'the mutation does not exist');
    assert.match(JSON.stringify(body.errors), /createLeadFormSubmission/);
  });
});
