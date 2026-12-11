/**
 * The HTTP layer (config/middlewares.ts): body limits that path case or a
 * trailing slash cannot get around, the Content API's JSON body limit, CORS
 * for the configured origins only, and request logs without secrets.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { startStrapi } from './harness.ts';

let app: Awaited<ReturnType<typeof startStrapi>>;

const postRaw = (path: string, body: string, headers: Record<string, string> = {}) =>
  fetch(`${app.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
const padded = (bytes: number) => JSON.stringify({ email: 'ada@example.com', message: 'x'.repeat(bytes) });

before(async () => {
  app = await startStrapi({ env: { IS_PROXIED: 'true', CLIENT_URL: 'https://site.test', CORS_ORIGINS: 'https://other.test, https://site.test/' } });
});

after(async () => {
  await app?.stop();
});

describe('body limits', () => {
  it('the contact limit holds whatever the path case or trailing slash', async () => {
    for (const path of ['/api/contact', '/api/Contact', '/API/CONTACT/', '/api/newsletter/Subscribe', '/api/Lead-Form-Submissions/']) {
      const res = await postRaw(path, padded(17 * 1024));
      assert.equal(res.status, 413, path);
    }
  });

  it('the forms limit holds whatever the path case', async () => {
    for (const path of ['/api/forms/x/submissions', '/api/FORMS/x/Submissions', '/Api/forms/x/START/']) {
      const res = await postRaw(path, padded(300 * 1024));
      assert.equal(res.status, 413, path);
    }
  });

  it('Content API JSON bodies are limited to 256 KB', async () => {
    const res = await postRaw('/api/articles', padded(300 * 1024));
    assert.equal(res.status, 413);
    const small = await postRaw('/api/articles', padded(1024));
    assert.notEqual(small.status, 413);
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    fetch(`${app.url}/api/articles`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET' } });

  it('answers the configured origins (CORS_ORIGINS, CLIENT_URL), with credentials', async () => {
    for (const origin of ['https://site.test', 'https://other.test']) {
      const res = await preflight(origin);
      assert.equal(res.headers.get('access-control-allow-origin'), origin);
      assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
    }
  });

  it('gives any other origin nothing', async () => {
    const res = await preflight('https://evil.test');
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal(res.headers.get('access-control-allow-credentials'), null);
    const get = await fetch(`${app.url}/api/articles`, { headers: { origin: 'https://evil.test' } });
    assert.equal(get.headers.get('access-control-allow-origin'), null);
  });
});

describe('request logs', () => {
  it('log the path, never tokens, secrets, codes or addresses from the query', async () => {
    const lines: string[] = [];
    const log = app.strapi.log;
    const original = log.http;
    log.http = (message: string) => {
      lines.push(String(message));
    };
    try {
      await fetch(`${app.url}/api/newsletter/unsubscribe?token=tok-SECRET-1&page=2`);
      await fetch(`${app.url}/api/newsletter/webhooks/brevo?secret=hook-SECRET-2`, { method: 'POST' });
      await fetch(`${app.url}/api/auth/callback?code=code-SECRET-3&email=ada%40example.com&Password=pw-SECRET-4`);
      await new Promise((r) => setTimeout(r, 50));
    } finally {
      log.http = original;
    }
    const all = lines.join('\n');
    assert.ok(lines.some((line) => line.includes('/api/newsletter/unsubscribe')), all);
    assert.doesNotMatch(all, /SECRET|ada(@|%40)example/);
    assert.ok(lines.some((line) => line.includes('page=2')), 'other parameters are kept');
  });
});

describe('GraphQL errors', () => {
  it('carry no stack trace, whatever NODE_ENV', async () => {
    const res = await fetch(`${app.url}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ nope }' }),
    });
    const body = (await res.json()) as { errors?: Array<{ extensions?: Record<string, unknown> }> };
    assert.ok(body.errors?.length);
    for (const error of body.errors!) assert.equal(error.extensions?.stacktrace, undefined);
    // Apollo adds them outside production and test unless told not to.
    assert.equal(app.strapi.plugin('graphql').config('apolloServer')?.includeStacktraceInErrorResponses, false);
  });
});
