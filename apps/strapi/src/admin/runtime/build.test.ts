import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import vm from 'node:vm';

import { adminBootScript, rewriteAdminHtml } from './build.ts';
import { adminRuntimeConfig, adminSlashLocation, enabledAdminPlugins } from '../../utils/admin-runtime-config.ts';

const HTML = `<html><head><title>Strapi Admin</title>
<script type="module" crossorigin src="../../strapi-abc.js"></script>
<link rel="modulepreload" crossorigin href="../../chunk-1.js">
<link rel="stylesheet" crossorigin href="../../strapi-abc.css">
<link rel="icon" href="https://example.com/x.svg">
</head><body><div id="strapi"></div></body></html>`;

const BUILT = { ADMIN_PATH: '/admin', STRAPI_ADMIN_BACKEND_URL: '/', STRAPI_ADMIN_AUTH_COOKIE_PATH: '/admin', STRAPI_TELEMETRY_DISABLED: 'true' };

/** Runs the boot script for a page at `pathname`: the env it sets and the tags it adds. */
function boot(pathname: string, built: Record<string, string> = BUILT) {
  const { tags } = rewriteAdminHtml(HTML);
  const added: { tag: string; url: string }[] = [];
  const element = (tag: string) => ({ tag, set href(url: string) { added.push({ tag, url }); }, set src(url: string) { added.push({ tag, url }); } });
  const window: Record<string, unknown> = {};
  vm.runInNewContext(adminBootScript(built, tags), {
    window,
    location: { pathname },
    document: { head: { appendChild() {} }, createElement: element },
  });
  return { env: window.__CMS_ADMIN_ENV__ as Record<string, string>, added: added.map((entry) => `${entry.tag} ${entry.url}`) };
}

describe('admin built without its URL', () => {
  it("index.html loads the boot script instead of the entry's tags", () => {
    const { html, tags } = rewriteAdminHtml(HTML);
    assert.deepEqual(tags, { scripts: ['strapi-abc.js'], styles: ['strapi-abc.css'], preloads: ['chunk-1.js'] });
    assert.equal((html.match(/cms-admin-boot\.js/g) ?? []).length, 1);
    assert.doesNotMatch(html, /strapi-abc/);
    // Absolute URLs are not the build's.
    assert.match(html, /https:\/\/example\.com\/x\.svg/);
  });

  it('at the root of a host', () => {
    for (const path of ['/admin', '/admin/', '/admin/content-manager/collection-types/api::page.page']) {
      const { env, added } = boot(path);
      assert.equal(env.ADMIN_PATH, '/admin', path);
      assert.equal(env.STRAPI_ADMIN_BACKEND_URL, '');
      assert.equal(env.STRAPI_ADMIN_AUTH_COOKIE_PATH, '/admin');
      assert.equal(env.STRAPI_TELEMETRY_DISABLED, 'true');
      assert.deepEqual(added, ['link /admin/strapi-abc.css', 'link /admin/chunk-1.js', 'script /admin/strapi-abc.js']);
    }
  });

  it('under a prefix (/strapi behind deploy/nginx)', () => {
    for (const path of ['/strapi/admin', '/strapi/admin/', '/strapi/admin/auth/login']) {
      const { env, added } = boot(path);
      assert.equal(env.ADMIN_PATH, '/strapi/admin', path);
      assert.equal(env.STRAPI_ADMIN_BACKEND_URL, '/strapi');
      assert.equal(env.STRAPI_ADMIN_AUTH_COOKIE_PATH, '/strapi/admin');
      assert.equal(added.at(-1), 'script /strapi/admin/strapi-abc.js');
    }
    assert.equal(boot('/a/b/admin/settings').env.ADMIN_PATH, '/a/b/admin');
  });

  it('keeps a backend on another origin and a cookie path set on purpose', () => {
    const { env } = boot('/strapi/admin/', { ...BUILT, STRAPI_ADMIN_BACKEND_URL: 'https://api.example.com', STRAPI_ADMIN_AUTH_COOKIE_PATH: '/' });
    assert.equal(env.STRAPI_ADMIN_BACKEND_URL, 'https://api.example.com');
    assert.equal(env.STRAPI_ADMIN_AUTH_COOKIE_PATH, '/');
  });

  it('`/admin` redirects to `admin/`, relative (any prefix stays)', () => {
    assert.equal(adminSlashLocation('/admin', ''), 'admin/');
    assert.equal(adminSlashLocation('/admin', '?a=1'), 'admin/?a=1');
  });
});

describe('admin runtime config', () => {
  it('names every switchable plugin, on when the server loaded it', () => {
    const config = adminRuntimeConfig(['content-manager', 'forms', 'meilisearch']);
    assert.equal(config.plugins.forms, true);
    assert.equal(config.plugins.meilisearch, true);
    assert.equal(config.plugins['oidc-sso'], false);
    assert.equal(config.plugins['content-manager'], undefined);
  });

  it('the admin leaves out the plugins that are off, and keeps all without a config', () => {
    const bundled = { 'content-manager': 1, forms: 2, 'oidc-sso': 3, meilisearch: 4 };
    const config = adminRuntimeConfig(['content-manager', 'forms']);
    assert.deepEqual(Object.keys(enabledAdminPlugins(bundled, config)), ['content-manager', 'forms']);
    assert.deepEqual(enabledAdminPlugins(bundled, null), bundled);
  });
});
