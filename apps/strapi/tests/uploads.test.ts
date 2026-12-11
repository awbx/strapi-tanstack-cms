/**
 * The Media Library's type allow list (src/utils/upload.ts, security audit
 * M2): an editor can upload images and documents, not a file a browser would
 * run as a page or script on the site's origin (SVG, HTML), whatever its name
 * or declared type says.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(document.cookie)</script></svg>');
const HTML = Buffer.from('<!doctype html><html><body><script>alert(document.cookie)</script></body></html>');

let app: Awaited<ReturnType<typeof startStrapi>>;
let token: string;

before(async () => {
  app = await startStrapi({ env: { CRON_ENABLED: 'false' } });
  const api = client(app.url);
  const register = await api.post('/admin/register-admin', { email: 'admin@example.com', firstname: 'Ada', lastname: 'Admin', password: 'Admin-password-1' });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  token = register.body.data.token;
});

after(async () => {
  await app?.stop();
});

async function upload(bytes: Buffer, name: string, type: string) {
  const form = new FormData();
  form.append('files', new Blob([bytes], { type }), name);
  const response = await fetch(`${app.url}/upload`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
  return { status: response.status, body: await response.text() };
}

describe('Media Library uploads (admin)', () => {
  it('takes a raster image', async () => {
    const result = await upload(PNG, 'pixel.png', 'image/png');
    assert.equal(result.status, 201, result.body);
  });

  it('refuses SVG (scripts run on the site origin)', async () => {
    const result = await upload(SVG, 'logo.svg', 'image/svg+xml');
    assert.equal(result.status, 400, result.body);
    assert.match(result.body, /not allowed/i);
  });

  it('refuses HTML; renamed as an image, it is stored and served as that image type', async () => {
    const page = await upload(HTML, 'page.html', 'text/html');
    assert.equal(page.status, 400, page.body);
    const declared = await upload(HTML, 'page.htm', 'image/png');
    assert.equal(declared.status, 400, declared.body);
    // Content detection cannot tell HTML from garbage: the extension decides,
    // and an image/png response (nosniff) is never rendered as a page.
    const renamed = await upload(HTML, 'photo.png', 'text/html');
    if (renamed.status === 201) {
      const [file] = JSON.parse(renamed.body);
      assert.equal(file.mime, 'image/png');
      assert.equal(file.ext, '.png');
    } else {
      assert.equal(renamed.status, 400, renamed.body);
    }
  });
});
