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
