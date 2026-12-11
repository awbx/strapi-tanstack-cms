/**
 * The form builder (plugin forms, packages/forms/SPEC.md): every public
 * route (form by slug and locale, access modes, collection options, file
 * uploads, starts, submissions with validation, spam, rate limit, duplicates
 * and capacity) and every admin route (forms CRUD, publish and versions,
 * duplicate, validate, submissions list, detail, update, bulk, exports,
 * stats, webhook deliveries, file downloads), with the RBAC actions, the
 * per-form roles, the audit log, the notifications, signed webhooks, the
 * GDPR source, retention and the orphan purge.
 *
 * SQLite by default; TEST_DATABASE_URL=postgres://… runs it on Postgres.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

import { addField, condition, createDefinition, deleteField, setRule, updateFieldSchema } from '@cms/forms';

import { client, startStrapi } from './harness.ts';

const FORM = 'plugin::forms.form';
const SUBMISSION = 'plugin::forms.form-submission';
const FILE = 'plugin::forms.form-file';
const DELIVERY = 'plugin::forms.webhook-delivery';
const LOG = 'plugin::audit-log.log';
const DAY = 86_400_000;

interface SentMail {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
}

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let strapi: any;
let superToken: string;
let filesDir: string;
let sent: SentMail[] = [];
let ipSeq = 0;
const nextIp = () => `198.51.100.${(ipSeq = (ipSeq % 250) + 1)}`;

/** Webhook receiver: records requests, answers `hookStatus`. */
const hook = { status: 200, received: [] as Array<{ headers: http.IncomingHttpHeaders; body: string }>, url: '', close: () => Promise.resolve() };

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f00000000049454e44ae426082', 'hex');

/** A public request from its own IP (the per-IP limits stay out of the way). */
async function publicRequest(method: string, url: string, { body, token, ip = nextIp(), headers = {} }: { body?: unknown; token?: string; ip?: string; headers?: Record<string, string> } = {}) {
  const res = await fetch(`${app.url}${url}`, {
    method,
    headers: {
      'x-forwarded-for': ip,
      ...(body !== undefined && { 'content-type': 'application/json' }),
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

/** The upload ticket of POST .../start for this visitor. */
async function startToken(slug: string, ip: string, token?: string): Promise<string> {
  const res = await publicRequest('POST', `/api/forms/${slug}/start`, { body: token ? { token } : {}, ip });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data.uploadToken;
}

/** Uploads from one IP, with a fresh upload ticket unless `startToken` is given (or false: none). */
async function upload(slug: string, field: string, bytes: Buffer, name: string, { token, ip = nextIp(), startToken: ticket }: { token?: string; ip?: string; startToken?: string | false } = {}) {
  const form = new FormData();
  form.set('field', field);
  if (token) form.set('token', token);
  const uploadToken = ticket === undefined ? await startToken(slug, ip, token) : ticket;
  if (uploadToken) form.set('uploadToken', uploadToken);
  form.set('file', new Blob([bytes]), name);
  const res = await fetch(`${app.url}/api/forms/${slug}/files`, { method: 'POST', headers: { 'x-forwarded-for': ip }, body: form });
  return { status: res.status, body: (await res.json().catch(() => null)) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const submit = (slug: string, answers: Record<string, unknown>, extra: Record<string, unknown> = {}, options: { ip?: string; token?: string } = {}) =>
  publicRequest('POST', `/api/forms/${slug}/submissions`, { body: { answers, elapsedMs: 8000, ...extra }, ...options });

/** Admin request with a token (super admin by default). */
async function admin(method: string, url: string, body?: unknown, token = superToken) {
  return api.request(method, url, { body, token });
}

async function rawAdmin(url: string, token = superToken) {
  const res = await fetch(`${app.url}${url}`, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, headers: res.headers, bytes: Buffer.from(await res.arrayBuffer()) };
}

async function adminWith(email: string, actions: string[]) {
  const role = await strapi.service('admin::role').create({ name: email, description: email });
  await strapi.service('admin::role').assignPermissions(
    role.id,
    actions.map((action) => ({ action, subject: null, properties: {}, conditions: [] })),
  );
  const user = await strapi.service('admin::user').create({ email, firstname: 'Ed', lastname: 'Itor', password: 'Editor-password-1', isActive: true, roles: [role.id] });
  const login = await api.post('/admin/login', { email, password: 'Editor-password-1' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { token: login.body.data.token as string, id: user.id as number, roleId: role.id as number };
}

async function waitFor<T>(probe: () => Promise<T | undefined | null | false>, what: string, ms = 5000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function logged(where: Record<string, unknown>) {
  await strapi.plugin('audit-log').service('recorder').flush();
  return strapi.db.query(LOG).findMany({ where, orderBy: [{ id: 'asc' }] });
}

/** A small form: name, email, a choice, and a comment shown only for "other". */
function smallDefinition() {
  let definition = createDefinition({ locales: ['en', 'fr'] });
  definition = addField(definition, 'shortText', { name: 'name', label: { en: 'Name', fr: 'Nom' }, required: true }).definition;
  definition = addField(definition, 'email', { name: 'email', label: { en: 'Email', fr: 'E-mail' }, required: true }).definition;
  definition = addField(definition, 'radio', {
    name: 'topic',
    label: { en: 'Topic', fr: 'Sujet' },
    required: true,
    options: [
      { value: 'sales', label: { en: 'Sales', fr: 'Ventes' } },
      { value: 'other', label: { en: 'Other', fr: 'Autre' } },
    ],
  }).definition;
  const comment = addField(definition, 'longText', { name: 'comment', label: { en: 'Comment', fr: 'Commentaire' } });
  definition = setRule(comment.definition, comment.elementPath!, { effect: 'SHOW', condition: condition('topic', 'equals', 'other') });
  definition = addField(definition, 'password', { name: 'pin', label: { en: 'PIN', fr: 'Code' } }).definition;
  definition = addField(definition, 'collection', { name: 'category', label: { en: 'Category', fr: 'Catégorie' }, source: { collection: 'categories' } }).definition;
  return definition;
}

let formSeq = 0;
/** Creates (and by default publishes) a form through the admin API. */
async function createForm(settings: Record<string, unknown> = {}, { publish = true, token = superToken } = {}) {
  formSeq += 1;
  const created = await admin('POST', '/forms/forms', { name: `Test ${formSeq}`, slug: `test-${formSeq}`, definition: smallDefinition(), ...settings }, token);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  if (!publish) return created.body.data;
  const published = await admin('POST', `/forms/forms/${created.body.data.id}/publish`, undefined, token);
  assert.equal(published.status, 200, JSON.stringify(published.body));
  return published.body.data;
}

const answersOf = (extra: Record<string, unknown> = {}) => ({ name: 'Ada', email: `ada${crypto.randomUUID().slice(0, 8)}@example.com`, topic: 'sales', ...extra });

before(async () => {
  filesDir = mkdtempSync(path.join(os.tmpdir(), 'forms-test-'));
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    hook.received.push({ headers: req.headers, body });
    res.writeHead(hook.status).end('ok');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  hook.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  hook.close = () => new Promise<void>((resolve) => server.close(() => resolve()));

  app = await startStrapi({
    env: {
      CRON_ENABLED: 'false',
      IS_PROXIED: 'true',
      FORMS_FILES_DIR: filesDir,
      FORMS_RATE_LIMIT_ATTEMPTS_MAX: '100000',
      FORMS_RATE_LIMIT_IP_MAX: '3',
      // The webhook receiver is on 127.0.0.1; no Turnstile in tests (each lifted in its own test).
      FORMS_WEBHOOK_ALLOW_PRIVATE: 'true',
      FORMS_CONFIRMATION_WITHOUT_CAPTCHA: 'true',
      ...(process.env.TEST_DATABASE_URL && { DATABASE_CLIENT: 'postgres', DATABASE_URL: process.env.TEST_DATABASE_URL }),
    },
    beforeListen(instance) {
      instance.plugin('email').service('email').send = async (mail: SentMail) => {
        sent.push(mail);
      };
    },
  });
  strapi = app.strapi;
  api = client(app.url);
  const register = await api.post('/admin/register-admin', { email: 'admin@example.com', firstname: 'Ada', lastname: 'Admin', password: 'Admin-password-1' });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  superToken = register.body.data.token;
  await strapi.plugin('i18n').service('locales').create({ code: 'fr', name: 'French (fr)' });
  const { seedExampleForms } = app.requireDist('src/plugins/forms/server/seed.js');
  assert.equal(await seedExampleForms(strapi), 4);
});

after(async () => {
  await app?.stop();
  await hook.close();
  rmSync(filesDir, { recursive: true, force: true });
});

beforeEach(() => {
  sent = [];
  hook.received = [];
  hook.status = 200;
});

describe('seeded examples', () => {
  it('are published in en and fr, and seeding again changes nothing', async () => {
    const { seedExampleForms } = app.requireDist('src/plugins/forms/server/seed.js');
    assert.equal(await seedExampleForms(strapi), 0);
    for (const slug of ['event-registration', 'job-application', 'satisfaction-survey', 'quote-request']) {
      const en = await publicRequest('GET', `/api/forms/${slug}?locale=en`);
      assert.equal(en.status, 200, `${slug}: ${JSON.stringify(en.body)}`);
      assert.equal(en.body.data.version, 1);
      assert.equal(en.body.data.availability, 'open');
      const fr = await publicRequest('GET', `/api/forms/${slug}?locale=fr`);
      assert.equal(fr.body.data.locale, 'fr');
      assert.notEqual(fr.body.data.title, en.body.data.title, `${slug} has a French title`);
    }
  });
});

describe('GET /api/forms/:slug', () => {
  it('serves the published version resolved for the locale, never the settings', async () => {
    const res = await publicRequest('GET', '/api/forms/quote-request?locale=fr');
    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.equal(data.slug, 'quote-request');
    assert.equal(data.title, 'Demander un devis');
    assert.equal(data.form.schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(data.form.schema.properties.company.title, 'Entreprise', 'texts are plain strings in the locale');
    assert.equal(data.form.uischema.type, 'Categorization');
    assert.equal(data.noindex, false);
    assert.deepEqual(data.spam, { honeypotField: 'website', minFillMs: 3000, turnstile: false });
    for (const secret of ['accessToken', 'webhooks', 'notifications', 'allowedRoles']) assert.equal(data[secret], undefined, secret);
  });

  it('falls back to the default locale', async () => {
    const res = await publicRequest('GET', '/api/forms/quote-request?locale=de');
    assert.equal(res.body.data.locale, 'en');
  });

  it('answers 404 for unknown slugs, drafts and invalid slugs', async () => {
    const draft = await createForm({}, { publish: false });
    assert.equal((await publicRequest('GET', '/api/forms/nope')).status, 404);
    assert.equal((await publicRequest('GET', `/api/forms/${draft.slug}`)).status, 404);
    assert.equal((await publicRequest('GET', '/api/forms/Not_A_Slug')).status, 404);
  });

  it('unlisted: 404 without the token, private and noindex with it', async () => {
    const form = await createForm({ access: 'unlisted' });
    const full = await admin('GET', `/forms/forms/${form.id}`);
    const token = full.body.data.accessToken;
    assert.ok(token);
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}`)).status, 404);
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}?token=wrong`)).status, 404);
    const res = await publicRequest('GET', `/api/forms/${form.slug}?token=${encodeURIComponent(token)}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.noindex, true);
    assert.match(res.headers.get('cache-control') ?? '', /private, no-store/);
    // A new link: the old one stops working.
    await admin('PUT', `/forms/forms/${form.id}`, { regenerateToken: true });
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}?token=${encodeURIComponent(token)}`)).status, 404);
  });

  it('signed-in: 401 without a session, 200 with a site user', async () => {
    const form = await createForm({ access: 'signed-in' });
    const anonymous = await publicRequest('GET', `/api/forms/${form.slug}`);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.error.details.code, 'AUTH_REQUIRED');
    const user = await strapi.db.query('plugin::users-permissions.user').create({
      data: { username: 'forms-user', email: 'forms-user@example.com', provider: 'local', confirmed: true, blocked: false },
    });
    const jwt = await strapi.plugin('users-permissions').service('jwt').issue({ id: user.id });
    const res = await publicRequest('GET', `/api/forms/${form.slug}`, { token: jwt });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control') ?? '', /private/);
    const submitted = await submit(form.slug, answersOf(), {}, { token: jwt });
    assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
    const row = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: submitted.body.data.id }, populate: ['user'] });
    assert.equal(row.user.id, user.id);
  });

  it('says when the form is scheduled, closed or full, with the closed message', async () => {
    const scheduled = await createForm({ opensAt: new Date(Date.now() + DAY).toISOString(), closedMessage: { en: 'Not yet', fr: 'Pas encore' } });
    const res = await publicRequest('GET', `/api/forms/${scheduled.slug}?locale=fr`);
    assert.equal(res.body.data.availability, 'scheduled');
    assert.equal(res.body.data.closedMessage, 'Pas encore');
    const refused = await submit(scheduled.slug, answersOf());
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.details.code, 'SCHEDULED');

    const over = await createForm({ closesAt: new Date(Date.now() - DAY).toISOString(), opensAt: new Date(Date.now() - 2 * DAY).toISOString() });
    assert.equal((await publicRequest('GET', `/api/forms/${over.slug}`)).body.data.availability, 'closed');

    const closed = await createForm();
    await admin('PUT', `/forms/forms/${closed.id}`, { formStatus: 'closed' });
    assert.equal((await publicRequest('GET', `/api/forms/${closed.slug}`)).body.data.availability, 'closed');
    assert.equal((await submit(closed.slug, answersOf())).body.error.details.code, 'CLOSED');
  });
});

describe('GET /api/forms/:slug/options/:field', () => {
  it('lists published entries of the source in the locale, searchable', async () => {
    const category = strapi.documents('api::category.category');
    const news = await category.create({ data: { name: 'News', slug: 'news' }, locale: 'en', status: 'published' });
    await category.update({ documentId: news.documentId, locale: 'fr', data: { name: 'Actualités', slug: 'actualites' }, status: 'published' });
    await category.create({ data: { name: 'Guides', slug: 'guides' }, locale: 'en', status: 'published' });
    const form = await createForm();
    const en = await publicRequest('GET', `/api/forms/${form.slug}/options/category?locale=en`);
    assert.equal(en.status, 200, JSON.stringify(en.body));
    assert.deepEqual(en.body.data.map((option: { label: string }) => option.label).sort(), ['Guides', 'News']);
    const fr = await publicRequest('GET', `/api/forms/${form.slug}/options/category?locale=fr`);
    assert.deepEqual(fr.body.data, [{ value: news.documentId, label: 'Actualités' }]);
    const search = await publicRequest('GET', `/api/forms/${form.slug}/options/category?locale=en&q=gui`);
    assert.deepEqual(search.body.data.map((option: { label: string }) => option.label), ['Guides']);
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}/options/name`)).status, 404, 'not a collection field');

    // The answer must be one of the options.
    assert.equal((await submit(form.slug, answersOf({ category: news.documentId }))).status, 201);
    const bad = await submit(form.slug, answersOf({ category: 'not-a-document' }));
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.body.error.details.errors[0].path, ['category']);
  });
});

describe('POST /api/forms/:slug/files', () => {
  it('stores a sniffed file privately and the submission attaches it', async () => {
    const res = await upload('job-application', 'cv', PDF, 'my cv.pdf');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.type, 'application/pdf');
    assert.equal(res.body.data.name, 'my cv.pdf');
    assert.match(res.body.data.ref, /^[A-Za-z0-9_-]{32}$/);

    const email = `jobs-${crypto.randomUUID().slice(0, 6)}@example.com`;
    const answers = { name: { first: 'Grace', last: 'Hopper' }, email, phone: '+33612345678', position: 'editor', cv: [res.body.data.ref], motivation: 'I like it.', privacy: true };
    const submitted = await submit('job-application', answers);
    assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
    const row = await strapi.db.query(FILE).findOne({ where: { ref: res.body.data.ref }, populate: ['submission'] });
    assert.equal(row.submission.documentId, submitted.body.data.id);

    // A reference works once.
    const again = await submit('job-application', { ...answers, email: `x${email}` });
    assert.equal(again.status, 400);
    assert.deepEqual(again.body.error.details.errors[0].path, ['cv']);
  });

  it('refuses executables, SVG, the wrong type and unknown fields', async () => {
    const exe = await upload('job-application', 'cv', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(64)]), 'cv.pdf');
    assert.equal(exe.status, 400);
    assert.equal(exe.body.error.details.code, 'FILE_TYPE');
    const svg = await upload('job-application', 'documents', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'a.png');
    assert.equal(svg.status, 400);
    const png = await upload('job-application', 'cv', PNG, 'cv.png');
    assert.equal(png.status, 400, 'a PNG is not a CV type');
    assert.equal((await upload('job-application', 'documents', PNG, 'photo.png')).status, 201);
    const unknown = await upload('job-application', 'name', PDF, 'cv.pdf');
    assert.equal(unknown.status, 400);
  });

  it('refuses files over the field limit (413), and bodies over the server limit before parsing', async () => {
    const config = strapi.config.get('plugin::forms');
    const previous = config.maxFileBytes;
    try {
      strapi.config.set('plugin::forms', { ...config, maxFileBytes: 1024 });
      const big = await upload('job-application', 'documents', Buffer.concat([PDF, Buffer.alloc(2000, 32)]), 'big.pdf');
      assert.equal(big.status, 413, JSON.stringify(big.body));
      const huge = await upload('job-application', 'documents', Buffer.concat([PDF, Buffer.alloc(200_000, 32)]), 'huge.pdf');
      assert.equal(huge.status, 413);
      assert.equal(huge.body.error.name, 'PayloadTooLargeError');
    } finally {
      strapi.config.set('plugin::forms', { ...config, maxFileBytes: previous });
    }
  });

  it('purges uploads no submission used after 2 hours', async () => {
    const res = await upload('job-application', 'documents', PDF, 'orphan.pdf');
    const row = await strapi.db.query(FILE).findOne({ where: { ref: res.body.data.ref } });
    assert.equal(await strapi.plugin('forms').service('maintenance').purgeOrphans(Date.now() + 1 * 3600_000), 0);
    assert.ok((await strapi.plugin('forms').service('maintenance').purgeOrphans(Date.now() + 3 * 3600_000)) >= 1);
    assert.equal(await strapi.db.query(FILE).findOne({ where: { id: row.id } }), null);
    await assert.rejects(strapi.plugin('forms').service('files').storage().get(row.storageKey).then((stream: NodeJS.ReadableStream) => new Promise((resolve, reject) => stream.on('error', reject).on('data', resolve))));
  });
});

describe('POST /api/forms/:slug/start', () => {
  it('counts started fills for the completion rate', async () => {
    const form = await createForm();
    for (let i = 0; i < 3; i += 1) assert.equal((await publicRequest('POST', `/api/forms/${form.slug}/start`, { body: {} })).status, 200);
    await submit(form.slug, answersOf());
    const stats = await admin('GET', `/forms/forms/${form.id}/stats?days=7`);
    assert.equal(stats.status, 200);
    assert.equal(stats.body.data.totals.starts, 3);
    assert.equal(stats.body.data.totals.submissions, 1);
    assert.equal(stats.body.data.totals.completionRate, 1 / 3);
    assert.equal(stats.body.data.submissions.length, 7);
    assert.equal(stats.body.data.submissions.at(-1).count, 1);
  });
});

describe('POST /api/forms/:slug/submissions', () => {
  it('validates with conditions: hidden answers dropped, required when shown, unknown fields refused', async () => {
    const form = await createForm();
    const missing = await submit(form.slug, { email: 'not-an-email', topic: 'other' });
    assert.equal(missing.status, 400);
    assert.equal(missing.body.error.details.code, 'VALIDATION');
    const paths = missing.body.error.details.errors.map((error: { path: string[] }) => error.path.join('.')).sort();
    assert.deepEqual(paths, ['email', 'name']);

    const unknown = await submit(form.slug, answersOf({ admin: true }));
    assert.equal(unknown.status, 400);

    const hidden = await submit(form.slug, answersOf({ topic: 'sales', comment: 'should go' }));
    assert.equal(hidden.status, 201, JSON.stringify(hidden.body));
    const row = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: hidden.body.data.id } });
    assert.equal(row.answers.comment, undefined, 'a hidden field is stripped');
    assert.equal(row.submissionStatus, 'new');
    assert.equal(row.language, 'en');
    assert.match(row.ipHash, /^[0-9a-f]{64}$/);
  });

  it('refuses answers breaking the builder’s rules, with each field’s own message in the submission’s language', async () => {
    let definition = smallDefinition();
    definition = addField(definition, 'shortText', { name: 'siret', label: { en: 'SIRET', fr: 'SIRET' } }).definition;
    definition = updateFieldSchema(definition, 'siret', { pattern: '^[0-9]{14}$', 'x-cms': { messages: { pattern: { en: 'Enter a valid SIRET number', fr: 'Saisissez un numéro SIRET valide' } } } });
    definition = addField(definition, 'number', { name: 'guests', label: { en: 'Guests', fr: 'Invités' } }).definition;
    definition = updateFieldSchema(definition, 'guests', { minimum: 1, maximum: 8, 'x-cms': { messages: { maximum: { en: 'Eight at most', fr: 'Huit au plus' } } } });
    definition = addField(definition, 'date', { name: 'visit', label: { en: 'Visit', fr: 'Visite' } }).definition;
    definition = updateFieldSchema(definition, 'visit', { 'x-cms': { minDate: 'today', maxDate: 'today+30' } });
    definition = addField(definition, 'longText', { name: 'note', label: { en: 'Note', fr: 'Note' } }).definition;
    definition = updateFieldSchema(definition, 'note', { minLength: 10 });
    formSeq += 1;
    const created = await admin('POST', '/forms/forms', { name: `Rules ${formSeq}`, slug: `rules-${formSeq}`, definition });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal((await admin('POST', `/forms/forms/${created.body.data.id}/publish`)).status, 200);
    const slug = `rules-${formSeq}`;
    const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
    const messages = (body: { error: { details: { errors: Array<{ path: string[]; message: string }> } } }) =>
      Object.fromEntries(body.error.details.errors.map((error) => [error.path.join('.'), error.message]));

    const wrong = answersOf({ siret: '123', guests: 9, visit: day(-2), note: 'short' });
    const en = await submit(slug, wrong);
    assert.equal(en.status, 400);
    assert.deepEqual(messages(en.body), {
      siret: 'Enter a valid SIRET number',
      guests: 'Eight at most',
      visit: `Choose a date on or after ${day(0)}.`,
      note: 'Enter at least 10 characters.',
    });
    const fr = await submit(slug, wrong, { locale: 'fr' });
    assert.equal(fr.status, 400);
    assert.equal(messages(fr.body).siret, 'Saisissez un numéro SIRET valide');
    assert.equal(messages(fr.body).guests, 'Huit au plus');
    assert.equal(messages(fr.body).note, 'Saisissez au moins 10 caractères.');
    assert.equal((await submit(slug, answersOf({ visit: day(31) }))).body.error.details.errors[0].message, `Choose a date on or before ${day(30)}.`);

    const right = await submit(slug, answersOf({ siret: '73282932000074', guests: 8, visit: day(3), note: 'Long enough, surely.' }));
    assert.equal(right.status, 201, JSON.stringify(right.body));
  });

  it('refuses to save a definition with an unsafe or broken pattern, or a bad date limit', async () => {
    const form = await createForm({}, { publish: false });
    for (const patch of [{ pattern: '^(a+)+$' }, { pattern: '^(ab' }, { 'x-cms': { minDate: 'tomorrow' } }]) {
      const definition = updateFieldSchema(smallDefinition(), 'name', patch);
      const res = await admin('PUT', `/forms/forms/${form.id}`, { definition });
      assert.equal(res.status, 400, JSON.stringify(patch));
      assert.deepEqual(res.body.error.details.errors[0].path.slice(0, 4), ['definition', 'schema', 'properties', 'name'], JSON.stringify(res.body.error.details.errors));
    }
  });

  it('recomputes calculated fields, pipes the success message and hashes passwords', async () => {
    const answers = {
      company: 'Acme',
      name: { first: 'Linus', last: 'T' },
      email: 'linus@example.com',
      service: 'web',
      pages: 10,
      urgent: false,
      extras: ['blog'],
      estimate: 1, // ignored: recomputed
    };
    const res = await submit('quote-request', answers, { locale: 'fr', sourcePage: '/fr/forms/quote-request' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(res.body.data.success, { type: 'message', message: 'Merci Linus, nous enverrons le devis détaillé à linus@example.com.' });
    const row = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: res.body.data.id } });
    assert.equal(row.answers.estimate, 10 * 350 + 600);
    assert.equal(row.language, 'fr');
    assert.equal(row.sourcePage, '/fr/forms/quote-request');

    const app2 = await createForm();
    const withPin = await submit(app2.slug, answersOf({ pin: 'secret-1234' }));
    const stored = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: withPin.body.data.id } });
    assert.match(stored.answers.pin, /^scrypt\$/);
  });

  it('skip logic: a step skipped by the form needs no answers', async () => {
    const res = await submit('quote-request', { company: 'Acme', name: { first: 'A', last: 'B' }, email: 'a@example.com', service: 'consulting', hours: 10, extras: ['shop'] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const row = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: res.body.data.id } });
    assert.equal(row.answers.extras, undefined, 'the skipped step is dropped');
    assert.equal(row.answers.estimate, 1200);
  });

  it('stores spam (honeypot, too fast) without notifying, answered like any other', async () => {
    const form = await createForm({ notifications: { staff: [{ to: ['admin@example.com'] }] } });
    const honeypot = await submit(form.slug, answersOf(), { website: 'http://spam.test' });
    const fast = await submit(form.slug, answersOf(), { elapsedMs: 100 });
    assert.equal(honeypot.status, 201);
    assert.equal(fast.status, 201);
    const rows = await strapi.db.query(SUBMISSION).findMany({ where: { form: { id: form.id } } });
    assert.deepEqual(rows.map((row: { submissionStatus: string }) => row.submissionStatus), ['spam', 'spam']);
    await new Promise((resolve) => setTimeout(resolve, 100));
    // (A previous test's confirmation may still land: only this form's staff address counts.)
    assert.equal(sent.filter((mail) => mail.to === 'admin@example.com').length, 0);
  });

  it('limits submissions per IP and form (429 with Retry-After)', async () => {
    const form = await createForm();
    const ip = '203.0.113.9';
    for (let i = 0; i < 3; i += 1) assert.equal((await submit(form.slug, answersOf(), {}, { ip })).status, 201);
    const limited = await submit(form.slug, answersOf(), {}, { ip });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.details.code, 'RATE_LIMITED');
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  });

  it('refuses a second answer per email (409 DUPLICATE)', async () => {
    const form = await createForm({ duplicates: 'email' });
    assert.equal((await submit(form.slug, answersOf({ email: 'Twice@Example.com' }))).status, 201);
    const again = await submit(form.slug, answersOf({ email: 'twice@example.com' }));
    assert.equal(again.status, 409);
    assert.equal(again.body.error.details.code, 'DUPLICATE');
  });

  it('one per user needs a session', async () => {
    const form = await createForm({ duplicates: 'user' });
    const anonymous = await submit(form.slug, answersOf());
    assert.equal(anonymous.status, 401);
  });

  it('stops at capacity (409 FULL) and the form says full', async () => {
    const form = await createForm({ maxSubmissions: 2 });
    const results = await Promise.all([1, 2, 3].map(() => submit(form.slug, answersOf())));
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 201, 409]);
    assert.equal(results.find((res) => res.status === 409)!.body.error.details.code, 'FULL');
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}`)).body.data.availability, 'full');
    // Deleting one frees its place.
    const [row] = await strapi.db.query(SUBMISSION).findMany({ where: { form: { id: form.id } }, limit: 1 });
    assert.equal((await admin('DELETE', `/forms/submissions/${row.documentId}`)).status, 204);
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}`)).body.data.availability, 'open');
  });

  it('refuses bodies over the limit before parsing', async () => {
    const res = await publicRequest('POST', '/api/forms/quote-request/submissions', { body: { answers: { notes: 'x'.repeat(300 * 1024) } } });
    assert.equal(res.status, 413);
  });
});

describe('after submit', () => {
  it('emails the staff (conditional routing) and the submitter in their language', async () => {
    // Staff are admin users who may read the form's submissions.
    await adminWith('sales@example.com', ['plugin::forms.submissions.read']);
    await adminWith('help@example.com', ['plugin::forms.submissions.read']);
    const form = await createForm({
      notifications: {
        staff: [{ to: ['sales@example.com'], when: condition('topic', 'equals', 'sales') }, { to: ['help@example.com'], when: condition('topic', 'equals', 'other') }],
        confirmation: { enabled: true, subject: { en: 'Thanks {{name}}', fr: 'Merci {{name}}' }, body: { en: 'We got it.', fr: 'Bien reçu.' }, includeFreeText: true },
      },
    });
    const res = await submit(form.slug, answersOf({ name: 'Zoé', email: 'zoe@example.com' }), { locale: 'fr' });
    assert.equal(res.status, 201);
    const mails = await waitFor(async () => (sent.length >= 2 ? sent : null), 'two emails');
    const staff = mails.find((mail) => mail.to === 'sales@example.com');
    assert.ok(staff, JSON.stringify(mails.map((mail) => mail.to)));
    assert.equal(staff.replyTo, 'zoe@example.com');
    assert.ok(!mails.some((mail) => mail.to.includes('help@example.com')));
    const confirmation = mails.find((mail) => mail.to === 'zoe@example.com')!;
    assert.equal(confirmation.subject, 'Merci Zoé');
    const row = await waitFor(async () => {
      const found = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: res.body.data.id } });
      return found?.notified ? found : null;
    }, 'notified');
    assert.deepEqual(row.notified, { staff: 'sent', confirmation: 'sent' });
  });

  it('posts HMAC-signed webhooks, retries failures with backoff and logs deliveries', async () => {
    const form = await createForm({ webhooks: [{ url: hook.url, secret: 'a-very-long-webhook-secret' }] });
    hook.status = 500;
    const res = await submit(form.slug, answersOf());
    const first = await waitFor(async () => {
      const row = await strapi.db.query(DELIVERY).findOne({ where: { form: { id: form.id } } });
      return row?.attempts === 1 ? row : null;
    }, 'a failed attempt');
    assert.equal(first.deliveryStatus, 'pending');
    assert.equal(first.lastStatus, 500);
    assert.ok(new Date(first.nextAt).getTime() > Date.now());

    const [request] = hook.received;
    const { verifyWebhook } = app.requireDist('src/plugins/forms/server/rules.js');
    assert.ok(verifyWebhook('a-very-long-webhook-secret', request.body, String(request.headers['x-cms-signature'])), 'signature verifies');
    const payload = JSON.parse(request.body);
    assert.equal(payload.event, 'submission.created');
    assert.equal(payload.submission.id, res.body.data.id);
    assert.equal(request.headers['x-cms-delivery'], String(first.id));

    hook.status = 204;
    const log = await admin('GET', `/forms/forms/${form.id}/deliveries`);
    assert.equal(log.status, 200);
    assert.equal(log.body.data[0].deliveryStatus, 'pending');
    assert.equal(log.body.data[0].payload, undefined, 'the log lists, the payload stays');
    const retried = await admin('POST', `/forms/forms/${form.id}/deliveries/${first.id}/retry`);
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.data.deliveryStatus, 'delivered');
    assert.equal((await admin('POST', `/forms/forms/${form.id}/deliveries/${first.id}/retry`)).status, 404, 'delivered: nothing to retry');
  });
});

describe('admin: forms', () => {
  it('creates with validation errors as JSON pointers, validates without saving', async () => {
    const bad = await admin('POST', '/forms/forms', { name: 'Bad', slug: 'bad-form', definition: { schema: { type: 'string' } } });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error.details.errors.length > 0);
    assert.equal(bad.body.error.details.errors[0].path[0], 'definition');
    const slug = await admin('POST', '/forms/forms', { name: 'Bad', slug: 'Bad Slug', definition: smallDefinition() });
    assert.equal(slug.status, 400);
    const taken = await admin('POST', '/forms/forms', { name: 'Dup', slug: 'quote-request', definition: smallDefinition() });
    assert.equal(taken.status, 400);

    const report = await admin('POST', '/forms/forms/validate', { definition: { ...smallDefinition(), version: 99 } });
    assert.equal(report.status, 200);
    assert.equal(report.body.data.ok, false);
    assert.ok(report.body.data.errors.every((issue: { pointer: string }) => issue.pointer.startsWith('/')));
    assert.equal((await admin('POST', '/forms/forms/validate', { definition: smallDefinition() })).body.data.ok, true);
  });

  it('publishes immutable versions; submissions keep theirs', async () => {
    const form = await createForm();
    const first = await submit(form.slug, answersOf());
    const definition = smallDefinition();
    definition.schema.properties!.name = { ...(definition.schema.properties!.name as object), title: { en: 'Full name', fr: 'Nom complet' } } as never;
    const saved = await admin('PUT', `/forms/forms/${form.id}`, { definition });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.data.hasChanges, true);
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}`)).body.data.form.schema.properties.name.title, 'Name', 'the site keeps the published version');

    const published = await admin('POST', `/forms/forms/${form.id}/publish`);
    assert.equal(published.body.data.version, 2);
    assert.equal(published.body.data.newVersion, true);
    const unchanged = await admin('POST', `/forms/forms/${form.id}/publish`);
    assert.equal(unchanged.body.data.version, 2);
    assert.equal(unchanged.body.data.newVersion, false);
    assert.equal((await publicRequest('GET', `/api/forms/${form.slug}`)).body.data.form.schema.properties.name.title, 'Full name');

    const versions = await admin('GET', `/forms/forms/${form.id}/versions`);
    assert.deepEqual(versions.body.data.map((row: { version: number }) => row.version), [2, 1]);
    const v1 = await admin('GET', `/forms/forms/${form.id}/versions/1`);
    assert.equal(v1.body.data.definition.schema.properties.name.title.en, 'Name');
    assert.equal((await admin('GET', `/forms/forms/${form.id}/versions/9`)).status, 404);

    const second = await submit(form.slug, answersOf());
    const rows = await strapi.db.query(SUBMISSION).findMany({ where: { documentId: { $in: [first.body.data.id, second.body.data.id] } }, orderBy: { id: 'asc' } });
    assert.deepEqual(rows.map((row: { version: number }) => row.version), [1, 2]);
  });

  it('lists, gets (secrets for managers), duplicates and deletes with everything attached', async () => {
    const form = await createForm({ webhooks: [{ url: 'https://hooks.example.com/x' }] });
    const list = await admin('GET', '/forms/forms');
    assert.ok(list.body.data.some((row: { id: number }) => row.id === form.id));
    const got = await admin('GET', `/forms/forms/${form.id}`);
    assert.equal(got.body.data.webhooks[0].secret.length > 20, true);

    const copy = await admin('POST', `/forms/forms/${form.id}/duplicate`);
    assert.equal(copy.status, 201);
    assert.equal(copy.body.data.slug, `${form.slug}-copy`);
    assert.equal(copy.body.data.formStatus, 'draft');
    assert.notEqual(copy.body.data.webhooks[0].secret, got.body.data.webhooks[0].secret);

    await submit(form.slug, answersOf());
    const uploaded = await upload(form.slug, 'name', PDF, 'x.pdf');
    assert.equal(uploaded.status, 400, 'no file field');
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}`)).status, 204);
    assert.equal(await strapi.db.query(SUBMISSION).count({ where: { form: { id: form.id } } }), 0);
    assert.equal((await admin('GET', `/forms/forms/${form.id}`)).status, 404);
  });

  it('refuses webhook URLs that are not https', async () => {
    await withSettings(
      (config) => ({ ...config, webhooks: { ...config.webhooks, allowPrivate: false } }),
      async () => {
        const res = await admin('POST', '/forms/forms', { name: 'Hook', slug: 'hook-form', definition: smallDefinition(), webhooks: [{ url: 'http://example.com/hook' }] });
        assert.equal(res.status, 400);
      },
    );
  });
});

describe('admin: builder support', () => {
  it('config, roles, list extras and autosave conflicts', async () => {
    const config = await admin('GET', '/forms/config');
    assert.equal(config.status, 200);
    assert.ok('siteUrl' in config.body.data);
    const roles = await admin('GET', '/forms/roles');
    assert.ok(roles.body.data.some((role: { superAdmin: boolean }) => role.superAdmin));

    const form = await createForm({ opensAt: '2020-01-01T00:00:00.000Z' });
    await submit(form.slug, answersOf());
    const list = await admin('GET', '/forms/forms');
    const row = list.body.data.find((item: { id: number }) => item.id === form.id);
    assert.ok(row.lastSubmissionAt, 'last submission');
    assert.equal(new Date(row.opensAt).toISOString(), '2020-01-01T00:00:00.000Z');

    const current = (await admin('GET', `/forms/forms/${form.id}`)).body.data;
    const saved = await admin('PUT', `/forms/forms/${form.id}`, { definition: current.definition, expectedUpdatedAt: current.updatedAt });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const stale = await admin('PUT', `/forms/forms/${form.id}`, { definition: current.definition, expectedUpdatedAt: current.updatedAt });
    if (new Date(saved.body.data.updatedAt).getTime() !== new Date(current.updatedAt).getTime()) {
      assert.equal(stale.status, 409, JSON.stringify(stale.body));
      assert.equal(stale.body.error.details.code, 'CONFLICT');
      assert.equal(stale.body.error.details.updatedAt, new Date(saved.body.data.updatedAt).toISOString());
    }
    const fresh = await admin('PUT', `/forms/forms/${form.id}`, { name: 'Renamed', expectedUpdatedAt: saved.body.data.updatedAt });
    assert.equal(fresh.status, 200);
  });
});

describe('admin: submissions', () => {
  let form: { id: number; slug: string };
  const ids: string[] = [];

  before(async () => {
    form = await createForm();
    for (const [index, extra] of [
      { name: 'Alice', topic: 'sales' },
      { name: 'Bob', topic: 'other', comment: '=HYPERLINK("http://evil")' },
      { name: 'Chloé', topic: 'sales' },
    ].entries()) {
      const res = await submit(form.slug, answersOf(extra), { locale: index === 2 ? 'fr' : 'en' });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      ids.push(res.body.data.id);
    }
    await submit(form.slug, answersOf({ name: 'Spammer' }), { website: 'x' });
  });

  it('lists with filters, search, sort and pagination in the database', async () => {
    const all = await admin('GET', `/forms/forms/${form.id}/submissions`);
    assert.equal(all.status, 200);
    assert.equal(all.body.meta.pagination.total, 3, 'spam only when asked');
    assert.equal(all.body.data[0].id, ids[2], 'newest first');
    assert.ok(all.body.data[0].preview.length > 0);

    const search = await admin('GET', `/forms/forms/${form.id}/submissions?q=chlo`);
    assert.deepEqual(search.body.data.map((row: { id: string }) => row.id), [ids[2]]);
    const fr = await admin('GET', `/forms/forms/${form.id}/submissions?language=fr`);
    assert.equal(fr.body.meta.pagination.total, 1);
    const spam = await admin('GET', `/forms/forms/${form.id}/submissions?submissionStatus=spam`);
    assert.equal(spam.body.meta.pagination.total, 1);
    const byAnswer = await admin('GET', `/forms/forms/${form.id}/submissions?answers[topic]=other`);
    assert.deepEqual(byAnswer.body.data.map((row: { id: string }) => row.id), [ids[1]]);
    const paged = await admin('GET', `/forms/forms/${form.id}/submissions?pageSize=2&page=2&sort=createdAt:asc`);
    assert.deepEqual(paged.body.data.map((row: { id: string }) => row.id), [ids[2]]);
    assert.equal(paged.body.meta.pagination.pageCount, 2);
    assert.equal((await admin('GET', `/forms/forms/${form.id}/submissions?pageSize=1000`)).status, 400);
  });

  it('gives the table its columns (fields of every version, removed ones marked), cells and answer sorts', async () => {
    const all = await admin('GET', `/forms/forms/${form.id}/submissions`);
    const fields = all.body.meta.fields as Array<{ path: string; removed: boolean; type: string; options?: unknown[] }>;
    assert.deepEqual(fields.map((field) => field.path), ['name', 'email', 'topic', 'comment', 'category']);
    assert.ok(!fields.some((field) => field.type === 'password'), 'passwords never shown');
    assert.equal(fields.find((field) => field.path === 'topic')!.options!.length, 2);
    const bob = all.body.data.find((row: { id: string }) => row.id === ids[1]);
    assert.equal(bob.cells.name, 'Bob');
    assert.equal(bob.cells.topic, 'Other');
    const byName = await admin('GET', `/forms/forms/${form.id}/submissions?sort=answers.name:asc`);
    assert.equal(byName.status, 200, JSON.stringify(byName.body));
    assert.deepEqual(byName.body.data.map((row: { cells: { name: string } }) => row.cells.name), ['Alice', 'Bob', 'Chloé']);
    const desc = await admin('GET', `/forms/forms/${form.id}/submissions?sort=answers.name:desc`);
    assert.deepEqual(desc.body.data.map((row: { cells: { name: string } }) => row.cells.name), ['Chloé', 'Bob', 'Alice']);
    assert.equal((await admin('GET', `/forms/forms/${form.id}/submissions?sort=answers.__proto__x:up`)).status, 400);

    // A new version without "comment": the column stays, marked removed.
    const other = await createForm();
    const current = await admin('GET', `/forms/forms/${other.id}`);
    const { definition } = deleteField(current.body.data.definition, 'comment', { removeReferences: true });
    assert.equal((await admin('PUT', `/forms/forms/${other.id}`, { definition })).status, 200);
    assert.equal((await admin('POST', `/forms/forms/${other.id}/publish`)).status, 200);
    const after = await admin('GET', `/forms/forms/${other.id}/submissions`);
    const comment = after.body.meta.fields.find((field: { path: string }) => field.path === 'comment');
    assert.equal(comment.removed, true);
    assert.equal(after.body.meta.fields.at(-1).path, 'comment', 'removed fields come after the current ones');
  });

  it('assignees: active admins who may read this form', async () => {
    const reader = await adminWith('assignee-reader@example.com', ['plugin::forms.submissions.read']);
    const outsider = await adminWith('assignee-outsider@example.com', ['plugin::forms.forms.manage']);
    const res = await admin('GET', `/forms/forms/${form.id}/assignees`);
    assert.equal(res.status, 200);
    const emails = res.body.data.map((user: { email: string }) => user.email);
    assert.ok(emails.includes('admin@example.com'));
    assert.ok(emails.includes('assignee-reader@example.com'));
    assert.ok(!emails.includes('assignee-outsider@example.com'), 'no read permission');
    const restricted = await createForm({ allowedRoles: [outsider.roleId] });
    const none = await admin('GET', `/forms/forms/${restricted.id}/assignees`);
    assert.ok(!none.body.data.some((user: { email: string }) => user.email === 'assignee-reader@example.com'), 'not in the allowed roles');
    assert.equal((await admin('GET', `/forms/forms/${form.id}/assignees`, undefined, outsider.token)).status, 403);
    void reader;
  });

  it('opens one (marked read, audited), updates status, notes and assignee', async () => {
    const res = await admin('GET', `/forms/submissions/${ids[0]}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.submissionStatus, 'read');
    assert.equal(res.body.data.summary.find((row: { path: string }) => row.path === 'name').text, 'Alice');
    const reads = await logged({ action: 'read', entryRef: ids[0] });
    assert.equal(reads.length, 1);

    const me = await strapi.db.query('admin::user').findOne({ where: { email: 'admin@example.com' } });
    const updated = await admin('PUT', `/forms/submissions/${ids[0]}`, { submissionStatus: 'archived', note: 'Called back', assignee: me.id });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.data.submissionStatus, 'archived');
    assert.equal(updated.body.data.notes[0].text, 'Called back');
    assert.equal(updated.body.data.assignee.id, me.id);
    const mine = await admin('GET', `/forms/forms/${form.id}/submissions?assignee=me&submissionStatus=archived`);
    assert.equal(mine.body.meta.pagination.total, 1);
    assert.equal((await admin('PUT', `/forms/submissions/${ids[0]}`, { submissionStatus: 'paid' })).status, 400);
  });

  it('exports CSV and XLSX, formula-safe, and audits it', async () => {
    const csv = await rawAdmin(`/forms/forms/${form.id}/submissions/export?format=csv`);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(csv.headers.get('content-disposition') ?? '', new RegExp(`${form.slug}-\\d{4}-\\d{2}-\\d{2}\\.csv`));
    const text = csv.bytes.toString('utf8');
    assert.equal(text.split('\r\n').filter(Boolean).length, 4, 'header + 3 rows (no spam)');
    assert.ok(text.includes(`"'=HYPERLINK(""http://evil"")"`), 'formula neutralized');
    assert.ok(!text.includes('Spammer'));

    const xlsx = await rawAdmin(`/forms/forms/${form.id}/submissions/export?format=xlsx&topic=x`);
    assert.equal(xlsx.status, 200);
    assert.equal(xlsx.bytes.subarray(0, 2).toString(), 'PK');
    const exports = await logged({ action: 'export' });
    assert.ok(exports.length >= 2);
  });

  it('bulk: status, assign, delete', async () => {
    const read = await admin('POST', `/forms/forms/${form.id}/submissions/bulk`, { ids: [ids[1], ids[2]], action: 'status', submissionStatus: 'read' });
    assert.equal(read.status, 200);
    assert.equal(read.body.data.count, 2);
    const assign = await admin('POST', `/forms/forms/${form.id}/submissions/bulk`, { ids: [ids[1]], action: 'assign', assignee: null });
    assert.equal(assign.body.data.count, 1);
    const removed = await admin('POST', `/forms/forms/${form.id}/submissions/bulk`, { ids: [ids[2], 'not-an-id'], action: 'delete' });
    assert.equal(removed.body.data.count, 1);
    assert.equal((await admin('GET', `/forms/submissions/${ids[2]}`)).status, 404);
  });
});

describe('admin: files', () => {
  it('streams a file as an attachment to readers of the form, audited', async () => {
    const up = await upload('job-application', 'documents', PNG, 'photo.png');
    const answers = { name: { first: 'F', last: 'L' }, email: `files-${crypto.randomUUID().slice(0, 6)}@example.com`, phone: '+33612345678', position: 'editor', cv: [(await upload('job-application', 'cv', PDF, 'cv.pdf')).body.data.ref], documents: [up.body.data.ref], motivation: 'x', privacy: true };
    const res = await submit('job-application', answers);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const detail = await admin('GET', `/forms/submissions/${res.body.data.id}`);
    assert.equal(detail.body.data.files.length, 2);

    const download = await rawAdmin(`/forms/files/${up.body.data.ref}`);
    assert.equal(download.status, 200);
    assert.deepEqual(download.bytes, PNG);
    assert.equal(download.headers.get('content-type'), 'image/png');
    assert.match(download.headers.get('content-disposition') ?? '', /^attachment; filename="photo.png"/);
    assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await logged({ action: 'download', entryRef: up.body.data.ref })).length, 1);
    assert.equal((await rawAdmin('/forms/files/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).status, 404);
    // Never through the public API.
    assert.ok([404, 405].includes((await publicRequest('GET', `/api/forms/job-application/files/${up.body.data.ref}`)).status));
    // Readers of other forms do not see it.
    const other = await adminWith('files-reader@example.com', ['plugin::forms.submissions.read']);
    const job = await strapi.db.query(FORM).findOne({ where: { slug: 'job-application' } });
    await strapi.db.query(FORM).update({ where: { id: job.id }, data: { allowedRoles: [999_999] } });
    assert.equal((await rawAdmin(`/forms/files/${up.body.data.ref}`, other.token)).status, 404);
    await strapi.db.query(FORM).update({ where: { id: job.id }, data: { allowedRoles: null } });
    assert.equal((await rawAdmin(`/forms/files/${up.body.data.ref}`, other.token)).status, 200);
  });
});

describe('permissions', () => {
  it('each route needs its action; per-form roles hide forms, submissions and files', async () => {
    const reader = await adminWith('reader@example.com', ['plugin::forms.submissions.read']);
    const manager = await adminWith('manager@example.com', ['plugin::forms.forms.manage']);
    const nobody = await adminWith('nobody@example.com', []);

    const restricted = await createForm({ allowedRoles: [manager.roleId] });
    const res = await submit(restricted.slug, answersOf());
    const open = await createForm();
    const openSubmission = await submit(open.slug, answersOf());

    // No forms permission at all.
    assert.equal((await admin('GET', '/forms/forms', undefined, nobody.token)).status, 403);
    // Reader: lists only what their role may see, cannot manage, cannot export.
    const list = await admin('GET', '/forms/forms', undefined, reader.token);
    assert.equal(list.status, 200);
    assert.ok(!list.body.data.some((row: { id: number }) => row.id === restricted.id));
    assert.ok(list.body.data.some((row: { id: number }) => row.id === open.id));
    assert.equal((await admin('GET', `/forms/forms/${restricted.id}`, undefined, reader.token)).status, 404);
    assert.equal((await admin('GET', `/forms/submissions/${res.body.data.id}`, undefined, reader.token)).status, 404);
    assert.equal((await admin('GET', `/forms/submissions/${openSubmission.body.data.id}`, undefined, reader.token)).status, 200);
    assert.equal((await admin('POST', '/forms/forms', { name: 'x', slug: 'x-form', definition: smallDefinition() }, reader.token)).status, 403);
    assert.equal((await admin('GET', `/forms/forms/${open.id}/submissions/export`, undefined, reader.token)).status, 403);
    assert.equal((await admin('DELETE', `/forms/submissions/${openSubmission.body.data.id}`, undefined, reader.token)).status, 403);
    assert.equal((await admin('PUT', `/forms/submissions/${openSubmission.body.data.id}`, { submissionStatus: 'archived' }, reader.token)).status, 403);
    assert.equal((await admin('POST', `/forms/forms/${open.id}/submissions/bulk`, { ids: [openSubmission.body.data.id], action: 'delete' }, reader.token)).status, 403);
    // Manager of the restricted form: sees it, but reading submissions is another permission.
    assert.equal((await admin('GET', `/forms/forms/${restricted.id}`, undefined, manager.token)).status, 200);
    assert.equal((await admin('GET', `/forms/forms/${restricted.id}/submissions`, undefined, manager.token)).status, 403);
    // A manager cannot give a form to roles, then lose it, without being super admin: the restriction holds for them too.
    const hidden = await admin('PUT', `/forms/forms/${open.id}`, { allowedRoles: [reader.roleId] }, manager.token);
    assert.equal(hidden.status, 200);
    assert.equal((await admin('GET', `/forms/forms/${open.id}`, undefined, manager.token)).status, 404);
    // Assignment only to people who can see the form.
    const assign = await admin('PUT', `/forms/submissions/${openSubmission.body.data.id}`, { assignee: manager.id });
    assert.equal(assign.status, 400);
  });
});

describe('personal data and retention', () => {
  it('is a source of the privacy export and erasure, files included', async () => {
    const email = `gdpr-${crypto.randomUUID().slice(0, 6)}@example.com`;
    const cv = (await upload('job-application', 'cv', PDF, 'cv.pdf')).body.data;
    const res = await submit('job-application', { name: { first: 'G', last: 'D' }, email, phone: '+33612345678', position: 'editor', cv: [cv.ref], motivation: 'x', privacy: true });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const privacy = strapi.service('api::privacy.privacy');
    const subject = await privacy.subjectFor({ email: email.toUpperCase() });
    const exported = await privacy.exportFor(subject);
    assert.equal(exported.data.formSubmissions.length, 1);
    assert.equal(exported.data.formSubmissions[0].form.slug, 'job-application');
    assert.deepEqual(exported.data.formSubmissions[0].files, [{ name: 'cv.pdf', type: 'application/pdf', size: PDF.length }]);
    const erased = await privacy.eraseFor(subject);
    assert.deepEqual(erased.formSubmissions, { deleted: 1 });
    assert.equal(await strapi.db.query(SUBMISSION).findOne({ where: { documentId: res.body.data.id } }), null);
    assert.equal(await strapi.db.query(FILE).findOne({ where: { ref: cv.ref } }), null);
  });

  it('deletes submissions past their form retention (0 keeps them)', async () => {
    const keep = await createForm({ retentionDays: 0 });
    const short = await createForm({ retentionDays: 30 });
    await submit(keep.slug, answersOf());
    await submit(short.slug, answersOf());
    const maintenance = strapi.plugin('forms').service('maintenance');
    assert.equal(await maintenance.purgeExpired(Date.now() + 10 * DAY), 0);
    const removed = await maintenance.purgeExpired(Date.now() + 31 * DAY);
    assert.ok(removed >= 1);
    assert.equal(await strapi.db.query(SUBMISSION).count({ where: { form: { id: short.id } } }), 0);
    assert.equal(await strapi.db.query(SUBMISSION).count({ where: { form: { id: keep.id } } }), 1);
  });
});

describe('Content Manager and Document Service', () => {
  it('no reserved attribute names: entries save through the Document Service; the Content Manager refuses them', async () => {
    // Strapi 5's reserved names (its own id, documentId, timestamps and creator fields aside).
    const RESERVED = ['meta', 'status', 'entryId', 'strapi', 'locale', 'localizations', 'strapi_assignee', 'strapi_stage', 'then', 'document', 'id', 'documentId', 'createdAt', 'updatedAt', 'publishedAt', 'createdBy', 'updatedBy'];
    for (const uid of [FORM, SUBMISSION, FILE, DELIVERY, 'plugin::forms.form-version', 'plugin::forms.form-start', 'plugin::forms.form-throttle']) {
      const declared = Object.keys(app.requireDist('src/plugins/forms/server/content-types.js').default[uid.split('.').pop()!].schema.attributes);
      for (const name of declared) assert.ok(!RESERVED.includes(name) && !/^_{0,2}strapi/i.test(name), `${uid}.${name} is reserved`);
    }
    const form = await createForm();
    const res = await submit(form.slug, answersOf());
    // What the Content Manager's save runs (and where a `status` attribute fails with "Invalid status").
    const updated = await strapi.documents(SUBMISSION).update({ documentId: res.body.data.id, data: { submissionStatus: 'archived' } });
    assert.equal(updated.submissionStatus, 'archived');
    const formRow = await strapi.db.query(FORM).findOne({ where: { id: form.id } });
    const renamed = await strapi.documents(FORM).update({ documentId: formRow.documentId, data: { name: 'Renamed', formStatus: 'closed' } });
    assert.equal(renamed.formStatus, 'closed');
    // Hidden from the Content Manager: its save route refuses these types (even for super admins),
    // so nothing bypasses the per-form roles; the plugin's routes are the only way in.
    const cm = '/content-manager/collection-types';
    assert.equal((await admin('PUT', `${cm}/${SUBMISSION}/${res.body.data.id}`, { submissionStatus: 'read' })).status, 403);
    const reader = await adminWith('cm-reader@example.com', ['plugin::forms.submissions.read']);
    assert.equal((await admin('GET', `${cm}/${SUBMISSION}`, undefined, reader.token)).status, 403);
  });
});

describe('private types', () => {
  it('are not in the Content API or GraphQL', async () => {
    for (const url of ['/api/form-submissions', '/api/forms-submissions', '/api/form-files']) {
      assert.ok([403, 404, 405].includes((await publicRequest('GET', url)).status), url);
    }
    const graphql = await publicRequest('POST', '/graphql', { body: { query: '{ __schema { queryType { fields { name } } } }' } });
    if (graphql.status === 200) {
      const names = graphql.body.data.__schema.queryType.fields.map((field: { name: string }) => field.name.toLowerCase());
      assert.ok(!names.some((name: string) => name.startsWith('forms') || name.startsWith('formsubmission') || name.startsWith('formfile') || name === 'form'), names.join(','));
    }
  });
});

// ─── Security regressions (audit of the form builder) ────────────────────────

/** Changes the plugin's settings for one test. */
async function withSettings(patch: (config: any) => any, run: () => Promise<void>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const config = strapi.config.get('plugin::forms');
  try {
    strapi.config.set('plugin::forms', patch(structuredClone(config)));
    await run();
  } finally {
    strapi.config.set('plugin::forms', config);
  }
}

async function notifiedRow(id: string) {
  return waitFor(async () => {
    const found = await strapi.db.query(SUBMISSION).findOne({ where: { documentId: id } });
    return found?.notified ? found : null;
  }, 'notified');
}

describe('security: staff routing and confirmations', () => {
  it('never routes staff email to an address the visitor typed', async () => {
    const free = await admin('POST', '/forms/forms', { name: 'Route', slug: 'route-free', definition: smallDefinition(), notifications: { staff: [{ toField: 'email' }] } });
    assert.equal(free.status, 400, JSON.stringify(free.body));
    assert.deepEqual(free.body.error.details.errors[0].path, ['notifications', 'staff', '0', 'toField']);
    const badOption = await admin('POST', '/forms/forms', { name: 'Route', slug: 'route-bad', definition: smallDefinition(), notifications: { staff: [{ toField: 'topic', toMap: { nope: ['admin@example.com'] } }] } });
    assert.equal(badOption.status, 400);

    // A choice routes to the addresses mapped to its options (server side).
    const form = await createForm({ notifications: { staff: [{ toField: 'topic', toMap: { sales: ['admin@example.com'] } }] } });
    const res = await submit(form.slug, answersOf({ topic: 'sales', email: 'visitor@example.com' }));
    assert.equal(res.status, 201);
    const mails = await waitFor(async () => (sent.length ? sent : null), 'staff email');
    assert.deepEqual(mails.map((mail) => mail.to), ['admin@example.com']);

    // A route saved before the fix (toField on an email field) sends nothing to the visitor's address.
    sent = [];
    await strapi.db.query(FORM).update({ where: { id: form.id }, data: { notifications: { staff: [{ to: ['admin@example.com'] }, { toField: 'email' }] } } });
    const legacy = await submit(form.slug, answersOf({ email: 'victim@example.com' }));
    await notifiedRow(legacy.body.data.id);
    assert.deepEqual(sent.map((mail) => mail.to), ['admin@example.com']);
  });

  it('confirmations repeat no free text by default and go once per address and hour', async () => {
    const form = await createForm({
      notifications: { confirmation: { enabled: true, subject: { en: 'Thanks {{name}}' }, body: { en: 'About {{comment}} ({{topic}})' }, includeAnswers: true } },
    });
    const email = `confirm-${crypto.randomUUID().slice(0, 6)}@example.com`;
    const first = await submit(form.slug, answersOf({ email, name: 'Buy pills at https://spam.example', topic: 'other', comment: 'Click https://phish.example' }));
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const row = await notifiedRow(first.body.data.id);
    assert.equal(row.notified.confirmation, 'sent');
    const [mail] = sent.filter((candidate) => candidate.to === email);
    assert.equal(mail.subject, 'Thanks');
    assert.doesNotMatch(`${mail.text}${mail.html}`, /spam\.example|phish\.example/);
    assert.match(mail.text!, /\(Other\)/, 'chosen options are repeated');

    sent = [];
    const second = await submit(form.slug, answersOf({ email: email.toUpperCase() }));
    const again = await notifiedRow(second.body.data.id);
    assert.equal(again.notified.confirmation, 'limited');
    assert.equal(sent.filter((candidate) => candidate.to === email).length, 0);
  });

  it('confirmations need Turnstile (unless the deployer lifts it)', async () => {
    const form = await createForm({ notifications: { confirmation: { enabled: true } } });
    await withSettings(
      (config) => ({ ...config, confirmations: { ...config.confirmations, requireCaptcha: true } }),
      async () => {
        const refused = await admin('POST', '/forms/forms', { name: 'C', slug: 'confirm-captcha', definition: smallDefinition(), notifications: { confirmation: { enabled: true } } });
        assert.equal(refused.status, 400);
        assert.equal(refused.body.error.details.code, 'CAPTCHA_REQUIRED');
        const config = await admin('GET', '/forms/config');
        assert.equal(config.body.data.confirmations, false);
        // Saved before: not sent.
        const res = await submit(form.slug, answersOf({ email: `cap-${crypto.randomUUID().slice(0, 6)}@example.com` }));
        const row = await notifiedRow(res.body.data.id);
        assert.equal(row.notified.confirmation, 'skipped');
      },
    );
  });
});

describe('security: who may route submissions', () => {
  it('notifications and webhooks need the submissions read permission; staff are admins who may read the form', async () => {
    const manager = await adminWith('sec-manager@example.com', ['plugin::forms.forms.manage']);
    const integrator = await adminWith('sec-integrator@example.com', ['plugin::forms.forms.manage', 'plugin::forms.submissions.read']);
    const reader = await adminWith('sec-reader@example.com', ['plugin::forms.submissions.read']);
    const form = await createForm();

    // forms.manage alone cannot send future submissions anywhere.
    assert.equal((await admin('PUT', `/forms/forms/${form.id}`, { notifications: { staff: [{ to: ['sec-manager@example.com'] }] } }, manager.token)).status, 403);
    assert.equal((await admin('PUT', `/forms/forms/${form.id}`, { webhooks: [{ url: 'https://hooks.example.com/steal' }] }, manager.token)).status, 403);
    assert.equal((await admin('POST', '/forms/forms', { name: 'M', slug: 'sec-manager-form', definition: smallDefinition(), webhooks: [{ url: 'https://hooks.example.com/steal' }] }, manager.token)).status, 403);
    assert.equal((await admin('PUT', `/forms/forms/${form.id}`, { name: 'Renamed' }, manager.token)).status, 200, 'other settings stay open');

    // Staff recipients: admin users who may read this form's submissions.
    const outsider = await admin('PUT', `/forms/forms/${form.id}`, { notifications: { staff: [{ to: ['outsider@example.com'] }] } }, integrator.token);
    assert.equal(outsider.status, 400, JSON.stringify(outsider.body));
    const noRead = await admin('PUT', `/forms/forms/${form.id}`, { notifications: { staff: [{ to: ['sec-manager@example.com'] }] } }, integrator.token);
    assert.equal(noRead.status, 400, 'a manager without read is not a recipient');
    const ok = await admin('PUT', `/forms/forms/${form.id}`, { notifications: { staff: [{ to: ['sec-reader@example.com', 'admin@example.com'] }] }, webhooks: [{ url: 'https://hooks.example.com/ok' }] }, integrator.token);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const hidden = await admin('PUT', `/forms/forms/${form.id}`, { allowedRoles: [integrator.roleId], notifications: { staff: [{ to: ['sec-reader@example.com'] }] } }, integrator.token);
    assert.equal(hidden.status, 400, 'the reader cannot see the form once restricted');

    // Destination changes are in the audit log.
    const changes = await logged({ action: 'update', contentType: FORM, entryRef: String(form.id) });
    assert.ok(changes.some((entry: { label: string }) => /webhooks: hooks\.example\.com/.test(entry.label) && /staff: sec-reader@example\.com/.test(entry.label)), JSON.stringify(changes.map((entry: { label: string }) => entry.label)));

    // On send: someone who lost access gets nothing.
    await strapi.db.query(FORM).update({ where: { id: form.id }, data: { allowedRoles: [integrator.roleId], webhooks: [] } });
    const res = await submit(form.slug, answersOf());
    await notifiedRow(res.body.data.id);
    assert.deepEqual(sent.map((mail) => mail.to), ['admin@example.com']);
    assert.equal(reader.id > 0, true);
  });

  it('read-only roles see webhook hosts, not URLs or secrets', async () => {
    const reader = await adminWith('sec-hooks-reader@example.com', ['plugin::forms.submissions.read']);
    const form = await createForm({ webhooks: [{ url: 'https://hooks.example.com/path?key=secret-in-url' }] });
    const got = await admin('GET', `/forms/forms/${form.id}`, undefined, reader.token);
    assert.equal(got.status, 200);
    assert.deepEqual(Object.keys(got.body.data.webhooks[0]).sort(), ['enabled', 'host', 'id']);
    assert.equal(got.body.data.webhooks[0].host, 'hooks.example.com');
  });

  it('lists of submissions are audited', async () => {
    const form = await createForm();
    await submit(form.slug, answersOf());
    assert.equal((await admin('GET', `/forms/forms/${form.id}/submissions?page=1`)).status, 200);
    const reads = await logged({ action: 'read', contentType: SUBMISSION, entryRef: String(form.id) });
    assert.equal(reads.length, 1);
  });
});

describe('security: uploads', () => {
  it('need the upload ticket of POST .../start, for this form and visitor', async () => {
    const ip = nextIp();
    const without = await upload('job-application', 'documents', PDF, 'a.pdf', { ip, startToken: false });
    assert.equal(without.status, 403, JSON.stringify(without.body));
    assert.equal(without.body.error.details.code, 'START_REQUIRED');
    const ticket = await startToken('job-application', ip);
    assert.equal((await upload('job-application', 'documents', PDF, 'a.pdf', { ip: nextIp(), startToken: ticket })).status, 403, 'another visitor');
    assert.equal((await upload('event-registration', 'documents', PDF, 'a.pdf', { ip, startToken: ticket })).status, 403, 'another form');
    assert.equal((await upload('job-application', 'documents', PDF, 'a.pdf', { ip, startToken: ticket })).status, 201);
  });

  it('caps unused uploads per IP in the database (429 UPLOAD_QUOTA)', async () => {
    await withSettings(
      (config) => ({ ...config, uploadQuota: { ...config.uploadQuota, ipBytes: PDF.length * 2 + 10 } }),
      async () => {
        const ip = nextIp();
        assert.equal((await upload('job-application', 'documents', PDF, 'a.pdf', { ip })).status, 201);
        assert.equal((await upload('job-application', 'documents', PDF, 'b.pdf', { ip })).status, 201);
        const over = await upload('job-application', 'documents', PDF, 'c.pdf', { ip });
        assert.equal(over.status, 429, JSON.stringify(over.body));
        assert.equal(over.body.error.details.code, 'UPLOAD_QUOTA');
        assert.equal((await upload('job-application', 'documents', PDF, 'd.pdf')).status, 201, 'other visitors are not blocked');
      },
    );
    await withSettings(
      (config) => ({ ...config, uploadQuota: { ...config.uploadQuota, totalBytes: 1 } }),
      async () => {
        assert.equal((await upload('job-application', 'documents', PDF, 'e.pdf')).status, 429, 'global cap');
      },
    );
  });

  it('purges unused uploads after 2 hours, every batch', async () => {
    const refs = [];
    for (let i = 0; i < 3; i += 1) refs.push((await upload('job-application', 'documents', PDF, `orphan-${i}.pdf`)).body.data.ref);
    const maintenance = strapi.plugin('forms').service('files');
    assert.equal(await maintenance.purgeOrphans(Date.now() + 1 * 3600_000, 1), 0);
    assert.ok((await maintenance.purgeOrphans(Date.now() + 3 * 3600_000, 1)) >= 3);
    assert.equal(await strapi.db.query(FILE).count({ where: { ref: { $in: refs } } }), 0);
  });

  it('stores the extension of the type found; refuses names that say another type or run', async () => {
    const polyglot = await upload('job-application', 'cv', PDF, 'cv.pdf.hta');
    assert.equal(polyglot.status, 400);
    assert.equal(polyglot.body.error.details.code, 'FILE_TYPE');
    assert.equal((await upload('job-application', 'documents', Buffer.from('@echo off\r\ndel /q C:\\\r\n'), 'run.bat')).status, 400);
    assert.equal((await upload('job-application', 'documents', PNG, 'x.png.html')).status, 400);
    const bare = await upload('job-application', 'cv', PDF, 'resume');
    assert.equal(bare.status, 201);
    assert.equal(bare.body.data.name, 'resume.pdf');

    // A row stored before the fix downloads with the type's extension.
    const cv = await upload('job-application', 'cv', PDF, 'cv.pdf');
    const answers = { name: { first: 'P', last: 'G' }, email: `poly-${crypto.randomUUID().slice(0, 6)}@example.com`, phone: '+33612345678', position: 'editor', cv: [cv.body.data.ref], motivation: 'x', privacy: true };
    assert.equal((await submit('job-application', answers)).status, 201);
    await strapi.db.query(FILE).update({ where: { ref: cv.body.data.ref }, data: { name: 'cv.pdf.hta' } });
    const download = await rawAdmin(`/forms/files/${cv.body.data.ref}`);
    assert.match(download.headers.get('content-disposition') ?? '', /^attachment; filename="cv_pdf_hta\.pdf"/);
  });
});

describe('security: webhooks and stored secrets', () => {
  it('never calls private addresses outside development (checked at send time), with a generic error', async () => {
    const saved = await admin('POST', '/forms/forms', { name: 'Hook', slug: 'hook-private', definition: smallDefinition(), webhooks: [{ url: 'https://10.0.0.5/hook' }] });
    assert.equal(saved.status, 201, 'tests allow private receivers (FORMS_WEBHOOK_ALLOW_PRIVATE)');
    await withSettings(
      (config) => ({ ...config, webhooks: { ...config.webhooks, allowPrivate: false } }),
      async () => {
        for (const url of ['https://10.0.0.5/hook', 'https://169.254.169.254/latest', 'https://localhost/x', 'https://hooks.example.com:8443/x', 'http://hooks.example.com/x']) {
          const refused = await admin('POST', '/forms/forms', { name: 'Hook', slug: `hook-${crypto.randomUUID().slice(0, 6)}`, definition: smallDefinition(), webhooks: [{ url }] });
          assert.equal(refused.status, 400, url);
        }
        // Saved while allowed (or a public name now resolving inside): refused when sending.
        const form = await createForm();
        await strapi.db.query(FORM).update({ where: { id: form.id }, data: { webhooks: [{ id: 'h1', url: hook.url, secret: 'a-very-long-webhook-secret', enabled: true }] } });
        await submit(form.slug, answersOf());
        const row = await waitFor(async () => {
          const found = await strapi.db.query(DELIVERY).findOne({ where: { form: { id: form.id } } });
          return found?.attempts === 1 ? found : null;
        }, 'an attempt');
        assert.equal(row.lastError, 'Refused: the address is not public');
        assert.equal(row.lastStatus, 0);
        assert.equal(hook.received.length, 0);
      },
    );
  });

  it('leaves password answers out of webhooks and shows them as "set" in the admin', async () => {
    const form = await createForm({ webhooks: [{ url: hook.url, secret: 'a-very-long-webhook-secret' }] });
    const res = await submit(form.slug, answersOf({ pin: 'secret-1234' }));
    await waitFor(async () => (hook.received.length ? true : null), 'a webhook');
    const payload = JSON.parse(hook.received[0].body);
    assert.equal('pin' in payload.submission.answers, false);
    assert.doesNotMatch(hook.received[0].body, /scrypt/);
    const detail = await admin('GET', `/forms/submissions/${res.body.data.id}`);
    assert.equal(detail.body.data.answers.pin, 'set');
    assert.doesNotMatch(JSON.stringify(detail.body), /scrypt/);
  });
});

describe('security: duplicates', () => {
  it('one per email holds under concurrent submissions (database uniqueness)', async () => {
    const form = await createForm({ duplicates: 'email' });
    const email = `race-${crypto.randomUUID().slice(0, 6)}@example.com`;
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => submit(form.slug, answersOf({ email }))));
    assert.deepEqual(results.map((result) => result.status).sort(), [201, 409, 409, 409, 409], JSON.stringify(results.map((result) => result.body?.error?.details?.code)));
    const stored = await strapi.db.query(SUBMISSION).count({ where: { form: { id: form.id } } });
    assert.equal(stored, 1);
    const count = await strapi.db.query(FORM).findOne({ where: { id: form.id }, select: ['submissionCount'] });
    assert.equal(count.submissionCount, 1, 'refused ones give their place back');
    // The database refuses a second row with the same key (what makes the race safe on Postgres).
    const [row] = await strapi.db.query(SUBMISSION).findMany({ where: { form: { id: form.id } } });
    assert.ok(row.dedupeKey?.startsWith(`email:${form.id}:`));
    await assert.rejects(strapi.db.query(SUBMISSION).create({ data: { form: form.id, version: 1, answers: {}, submissionStatus: 'new', dedupeKey: row.dedupeKey } }));
    // Marked spam: the person may answer again.
    assert.equal((await admin('PUT', `/forms/submissions/${row.documentId}`, { submissionStatus: 'spam' })).status, 200);
    assert.equal((await submit(form.slug, answersOf({ email }))).status, 201);
  });
});
