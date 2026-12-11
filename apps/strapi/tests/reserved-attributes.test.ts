/**
 * Strapi 5 reserves some attribute names: `status` (draft/published) and
 * `locale` are read from the body by the Content Manager and the Document
 * Service, so an attribute of that name cannot be saved from the admin
 * ("Invalid status"). No content type or component of this app uses one,
 * and the types that did save through the Content Manager admin API.
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const CM = '/content-manager/collection-types';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let token: string;

before(async () => {
  app = await startStrapi();
  api = client(app.url);
  const register = await api.post('/admin/register-admin', { email: 'admin@example.com', firstname: 'Ada', lastname: 'Admin', password: 'Admin-password-1' });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  token = register.body.data.token;
});

after(async () => {
  await app?.stop();
});

const cases = [
  {
    uid: 'api::newsletter-subscriber.newsletter-subscriber',
    create: { email: 'reader@example.com', subscriptionStatus: 'pending', source: 'admin', preferredLocale: 'en' },
    update: { subscriptionStatus: 'subscribed', preferredLocale: 'fr' },
  },
  {
    uid: 'api::contact-message.contact-message',
    create: { name: 'Ada', email: 'ada@example.com', message: 'Hello', consent: true, inboxStatus: 'new' },
    update: { inboxStatus: 'answered' },
  },
  {
    uid: 'api::lead-form-submission.lead-form-submission',
    create: { email: 'lead@example.com', inboxStatus: 'seen', location: 'home' },
    update: { inboxStatus: 'contacted' },
  },
  {
    uid: 'api::consent-record.consent-record',
    create: { consentId: 'visitor-0001', policyVersion: 1, preferences: true, analytics: false, marketing: false, pageLocale: 'en' },
    update: { pageLocale: 'fr' },
  },
];

describe('types that had a reserved attribute save in the admin', () => {
  for (const { uid, create, update } of cases) {
    it(uid, async () => {
      const created = await api.request('POST', `${CM}/${uid}`, { token, body: create });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const { documentId } = created.body.data;

      const updated = await api.request('PUT', `${CM}/${uid}/${documentId}`, { token, body: { ...create, ...update } });
      assert.equal(updated.status, 200, JSON.stringify(updated.body));
      for (const [key, value] of Object.entries(update)) assert.equal(updated.body.data[key], value, key);

      const stored = await app.strapi.documents(uid).findOne({ documentId });
      for (const [key, value] of Object.entries(update)) assert.equal(stored[key], value, key);
    });
  }
});

/** Strapi 5's reserved names, and the fields it adds to every type itself. */
const RESERVED = new Set([
  'meta',
  'status',
  'entryId',
  'strapi',
  'locale',
  'localizations',
  'strapi_assignee',
  'strapi_stage',
  'then',
  'document',
  'id',
  'documentId',
  'createdAt',
  'updatedAt',
  'publishedAt',
  'createdBy',
  'updatedBy',
]);
const STRAPI_PREFIX = /^_{0,2}strapi/i;
const isReserved = (name: string) => RESERVED.has(name) || STRAPI_PREFIX.test(name);

describe('reserved names', () => {
  // This app's own types (src/api and the local plugins in src/plugins), as declared, before Strapi adds its fields.
  const localPlugins = readdirSync(path.resolve(import.meta.dirname, '../src/plugins'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const own = (uid: string) => uid.startsWith('api::') || localPlugins.some((name) => uid.startsWith(`plugin::${name}.`));

  it('no content type or component of the app uses a reserved attribute or type name', () => {
    const found: string[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [uid, model] of Object.entries<any>(app.strapi.contentTypes)) {
      if (!own(uid)) continue;
      const declared = model.__schema__?.attributes ?? model.attributes ?? {};
      for (const name of Object.keys(declared)) if (isReserved(name)) found.push(`${uid}.${name}`);
      for (const name of [model.info?.singularName, model.info?.pluralName, model.collectionName]) {
        if (name && STRAPI_PREFIX.test(name)) found.push(`${uid} (type name ${name})`);
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [uid, component] of Object.entries<any>(app.strapi.components)) {
      const declared = component.__schema__?.attributes ?? component.attributes ?? {};
      for (const name of Object.keys(declared)) if (name !== 'id' && isReserved(name)) found.push(`${uid}.${name}`);
    }
    assert.deepEqual(found, [], `reserved names in use: ${found.join(', ')}`);
  });

  it('checks the app types and components, every local plugin included', () => {
    const checked = Object.keys(app.strapi.contentTypes).filter(own);
    assert.ok(checked.length > 10);
    assert.ok(Object.keys(app.strapi.components).length > 5);
    const plugins = ['forms', 'publish-schedule', 'audit-log', 'auth-extras'];
    plugins.push('workflow-example'); // workflow-example
    for (const name of plugins) {
      assert.ok(localPlugins.includes(name), `src/plugins/${name}`);
      assert.ok(checked.some((uid) => uid.startsWith(`plugin::${name}.`)), `plugin::${name} types are checked`);
    }
  });
});
