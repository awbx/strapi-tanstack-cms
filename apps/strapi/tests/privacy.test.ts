/**
 * Personal data (README "Personal data"): the account's export
 * (`GET /auth/me/export`), its deletion with re-authentication
 * (`GET|POST /auth/me/reauth`, `DELETE /auth/me`), the super admins' routes
 * for requests by email, and the retention purge. Strapi in-process on a
 * temp SQLite file, over HTTP; the newsletter provider is a fetch stub.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const USER = 'plugin::users-permissions.user';
const IDENTITY = 'plugin::auth-extras.auth-identity';
const NEWSLETTER = 'api::newsletter-subscriber.newsletter-subscriber';
const CONTACT = 'api::contact-message.contact-message';
const LEAD = 'api::lead-form-submission.lead-form-submission';
const CONSENT = 'api::consent-record.consent-record';
const REQUEST = 'plugin::workflow-example.request'; // workflow-example
const COMMENT = 'plugin::workflow-example.comment'; // workflow-example
const SESSION = 'admin::session';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let seq = 0;
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq += 1)}`;

let providerCalls: Array<{ method: string; url: string }> = [];
const realFetch = globalThis.fetch;

type Session = { jwt: string; refreshToken: string; user: { id: number; email: string; username: string } };

/** A new account signed in with a magic link (passwordless). */
async function magicLinkSession(email = `${unique('gdpr')}@example.com`): Promise<Session> {
  assert.equal((await api.post('/api/auth/magic-link/send', { email })).status, 204);
  const sent = app.strapi.config.get('plugin::auth-extras').magicLink.sendMagicLink.sent;
  const { token } = sent.filter((m: { email: string }) => m.email === email).at(-1);
  const res = await api.post('/api/auth/magic-link/verify', { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

/** A confirmed account with a password, signed in with it. */
async function passwordSession(password = 'Correct-horse-1'): Promise<Session & { password: string }> {
  const email = `${unique('pw')}@example.com`;
  const role = await app.strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } });
  await app.strapi.plugin('users-permissions').service('user').add({
    username: unique('pw'),
    email,
    password,
    provider: 'local',
    confirmed: true,
    blocked: false,
    role: role.id,
  });
  const res = await api.post('/api/auth/local', { identifier: email, password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { ...res.body, password };
}

/** Makes the session look signed in `minutes` ago (and never re-confirmed). */
async function ageSession(userId: number, minutes: number) {
  const rows = await app.strapi.db.query(SESSION).findMany({ where: { userId: String(userId) } });
  for (const row of rows) {
    const metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : (row.metadata ?? {});
    const loginAt = new Date(Date.now() - minutes * 60_000).toISOString();
    await app.strapi.db.query(SESSION).update({ where: { id: row.id }, data: { metadata: { ...metadata, loginAt, reauthAt: undefined } } });
  }
}

/** Everything the site keeps for one address, as a visitor and a user would leave it. */
async function leaveTraces(email: string, userId: number) {
  const shouted = email.toUpperCase();
  await app.strapi.db.query(CONTACT).create({ data: { name: 'Ada', email: shouted, message: 'Call me back', consent: true, inboxStatus: 'new', ipHash: 'iphash-secret', userAgent: 'test-agent', spamReason: null } });
  await app.strapi.db.query(LEAD).create({ data: { email, location: 'footer', inboxStatus: 'seen' } });
  await app.strapi.db.query(NEWSLETTER).create({
    data: { email, subscriptionStatus: 'subscribed', source: 'profile', user: userId, providerId: 'brevo-42', ipHash: 'iphash-secret', syncPending: false },
  });
  const traces: { requestId?: number } = {};
  // workflow-example:begin
  const request = await app.strapi.db.query(REQUEST).create({
    data: { kind: 'room', title: 'Offsite', requestStatus: 'draft', history: [], contactName: 'Ada Lovelace', contactEmail: email, contactPhone: '+212612345678', submitter: userId },
  });
  await app.strapi.db.query(COMMENT).create({ data: { body: 'Any update?', authorType: 'user', author: userId, request: request.id } });
  traces.requestId = request.id as number;
  // workflow-example:end
  return traces;
}

const withBrevo = () =>
  app.strapi.config.set('newsletter', { ...app.strapi.config.get('newsletter'), provider: 'brevo', brevo: { apiKey: 'k', listId: 7, baseUrl: 'https://brevo.test/v3' } });

async function adminSession(roleCode: string) {
  const role = await app.strapi.db.query('admin::role').findOne({ where: { code: roleCode } });
  const email = `${unique('staff')}@example.com`;
  const password = 'Staff-password-1';
  await app.strapi.service('admin::user').create({ email, firstname: 'Sam', lastname: 'Staff', password, isActive: true, roles: [role.id] });
  const res = await api.post('/admin/login', { email, password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data.token as string;
}

before(async () => {
  app = await startStrapi({ env: { NEWSLETTER_CRON: 'false' } });
  api = client(app.url);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith('https://brevo.test/')) return realFetch(input, init);
    providerCalls.push({ method: init?.method ?? 'GET', url });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.stop();
});

describe('GET /auth/me/export', () => {
  it("is everything about the signed-in user, and only theirs, as a download", async () => {
    const session = await magicLinkSession();
    await leaveTraces(session.user.email, session.user.id);
    const stranger = `${unique('other')}@example.com`;
    await app.strapi.db.query(CONTACT).create({ data: { name: 'Bob', email: stranger, message: 'Not yours', consent: true, inboxStatus: 'new' } });

    const res = await fetch(`${app.url}/api/auth/me/export`, { headers: { authorization: `Bearer ${session.jwt}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="my-data-\d{4}-\d{2}-\d{2}\.json"/);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    const text = await res.text();
    const body = JSON.parse(text);

    assert.equal(body.format, 'cms-personal-data/1');
    assert.deepEqual(body.subject.emails, [session.user.email]);
    assert.equal(body.data.account.user.email, session.user.email);
    assert.equal(body.data.account.identities[0].provider, 'magic_link');
    assert.equal(body.data.account.sessions.length, 1);
    assert.ok(body.data.account.sessions[0].loginAt);
    assert.equal(body.data.newsletter[0].status, 'subscribed');
    assert.equal(body.data.contactMessages.length, 1);
    assert.equal(body.data.contactMessages[0].message, 'Call me back');
    assert.equal(body.data.leadFormSubmissions[0].location, 'footer');
    assert.equal(body.data.workflowRequests.requests[0].contactName, 'Ada Lovelace'); // workflow-example
    assert.equal(body.data.workflowRequests.comments[0].body, 'Any update?'); // workflow-example

    // No secrets and nobody else's data.
    const user = await app.strapi.db.query(USER).findOne({ where: { id: session.user.id } });
    const sessionRow = await app.strapi.db.query(SESSION).findOne({ where: { userId: String(session.user.id) } });
    for (const secret of [session.jwt, session.refreshToken, sessionRow.sessionId, 'iphash-secret', stranger]) {
      assert.ok(!text.includes(secret), `the export leaks ${secret}`);
    }
    for (const key of ['password', 'resetPasswordToken', 'confirmationToken', 'tokenHash', 'ipHash', 'spamReason', 'sessionId', 'syncAttempts']) {
      assert.ok(!text.includes(`"${key}"`), `the export has a "${key}" field`);
    }
    assert.ok(user);
  });

  it('needs a session', async () => {
    assert.equal((await api.get('/api/auth/me/export')).status, 401);
  });
});

describe('DELETE /auth/me', () => {
  it('needs a recent sign-in for a passwordless account', async () => {
    const session = await magicLinkSession();
    const fresh = await api.get('/api/auth/me/reauth', { token: session.jwt });
    assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.body, { method: 'recentSignIn', recentSignIn: true, maxAgeSeconds: 600 });

    await ageSession(session.user.id, 30);
    const stale = await api.get('/api/auth/me/reauth', { token: session.jwt });
    assert.equal(stale.body.recentSignIn, false);
    const refused = await api.request('DELETE', '/api/auth/me', { token: session.jwt });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.error.details.code, 'REAUTH_REQUIRED', JSON.stringify(refused.body));
    assert.ok(await app.strapi.db.query(USER).findOne({ where: { id: session.user.id } }));
    // No password to confirm with.
    assert.equal((await api.post('/api/auth/me/reauth', { password: 'anything' }, { token: session.jwt })).status, 400);

    // Signing in again (a new magic link) is the confirmation.
    const again = await magicLinkSession(session.user.email);
    const deleted = await api.request('DELETE', '/api/auth/me', { token: again.jwt });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.equal(await app.strapi.db.query(USER).findOne({ where: { id: session.user.id } }), null);
  });

  it('asks an account with a password for it again', async () => {
    const session = await passwordSession();
    const status = await api.get('/api/auth/me/reauth', { token: session.jwt });
    assert.equal(status.body.method, 'password');
    await ageSession(session.user.id, 30);
    assert.equal((await api.request('DELETE', '/api/auth/me', { token: session.jwt })).status, 403);

    const wrong = await api.post('/api/auth/me/reauth', { password: 'not-it' }, { token: session.jwt });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error.details.code, 'INVALID_PASSWORD');
    assert.equal((await api.request('DELETE', '/api/auth/me', { token: session.jwt })).status, 403);

    const right = await api.post('/api/auth/me/reauth', { password: session.password }, { token: session.jwt });
    assert.equal(right.status, 200, JSON.stringify(right.body));
    assert.equal(right.body.recentSignIn, true);
    assert.equal((await api.request('DELETE', '/api/auth/me', { token: session.jwt })).status, 204);

    // Gone: the password no longer signs in.
    const signIn = await api.post('/api/auth/local', { identifier: session.user.email, password: session.password });
    assert.equal(signIn.status, 400);
  });

  it('stops guessing the password after 5 wrong tries', async () => {
    const session = await passwordSession();
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await api.post('/api/auth/me/reauth', { password: `wrong-${i}` }, { token: session.jwt })).status, 400);
    }
    const limited = await api.post('/api/auth/me/reauth', { password: session.password }, { token: session.jwt });
    assert.equal(limited.status, 429);
  });

  it('erases the account and every trace; workflow requests are anonymized', async () => {
    withBrevo();
    const session = await magicLinkSession();
    const traces = await leaveTraces(session.user.email, session.user.id);
    const other = `${unique('keep')}@example.com`;
    await app.strapi.db.query(CONTACT).create({ data: { name: 'Bob', email: other, message: 'Keep me', consent: true, inboxStatus: 'new' } });
    providerCalls = [];

    const res = await api.request('DELETE', '/api/auth/me', { token: session.jwt });
    assert.equal(res.status, 204, JSON.stringify(res.body));

    const id = session.user.id;
    const email = session.user.email;
    assert.equal(await app.strapi.db.query(USER).findOne({ where: { id } }), null);
    assert.equal(await app.strapi.db.query(IDENTITY).count({ where: { email } }), 0);
    assert.equal(await app.strapi.db.query(SESSION).count({ where: { userId: String(id) } }), 0);
    assert.equal(await app.strapi.db.query('plugin::auth-extras.auth-verification').count({ where: { identifier: email } }), 0);
    assert.equal(await app.strapi.db.query(NEWSLETTER).count({ where: { email } }), 0);
    assert.deepEqual(providerCalls.map((c) => c.method), ['DELETE'], 'the newsletter provider erased the address');
    assert.equal(await app.strapi.db.query(CONTACT).count({ where: { email: { $eqi: email } } }), 0);
    assert.equal(await app.strapi.db.query(LEAD).count({ where: { email } }), 0);
    assert.equal(await app.strapi.db.query(CONTACT).count({ where: { email: other } }), 1);

    // workflow-example:begin
    const request = await app.strapi.db.query(REQUEST).findOne({ where: { id: traces.requestId }, populate: ['submitter', 'comments'] });
    assert.ok(request, 'the request stays');
    assert.equal(request.submitter, null);
    assert.equal(request.contactName, null);
    assert.equal(request.contactEmail, null);
    assert.equal(request.contactPhone, null);
    const comment = await app.strapi.db.query(COMMENT).findOne({ where: { request: traces.requestId }, populate: ['author'] });
    assert.equal(comment.author, null);
    assert.equal(comment.body, 'Any update?');
    // workflow-example:end

    // The tokens are dead.
    assert.equal((await api.get('/api/auth/me', { token: session.jwt })).status, 401);
    assert.equal((await api.post('/api/auth/refresh', { refreshToken: session.refreshToken })).status >= 400, true);
  });
});

describe('unverified addresses', () => {
  const privacy = () => app.strapi.service('api::privacy.privacy');

  it("an identity whose email the provider did not verify brings in nobody's data", async () => {
    const session = await magicLinkSession();
    const victim = `${unique('victim')}@example.com`;
    await app.strapi.db.query(CONTACT).create({ data: { name: 'Victim', email: victim, message: 'Private words', consent: true, inboxStatus: 'new' } });
    // Linked from the account page: any email, verified or not.
    await app.strapi.db.query(IDENTITY).create({ data: { user: session.user.id, provider: 'oidc', providerUserId: unique('sub'), email: victim, verifiedAt: null } });
    await app.strapi.db.query(IDENTITY).create({ data: { user: session.user.id, provider: 'microsoft', providerUserId: unique('oid'), email: `${unique('alias')}@example.com`, verifiedAt: new Date() } });

    const subject = await privacy().subjectFor({ userId: session.user.id });
    assert.ok(!subject.emails.includes(victim), JSON.stringify(subject.emails));
    assert.equal(subject.emails.length, 2, 'the account email and the verified identity');
    const exported = await privacy().exportFor(subject);
    assert.ok(!JSON.stringify(exported.data.contactMessages).includes('Private words'));
  });

  it("an account whose email was never confirmed does not export or erase that address's data", async () => {
    const victim = `${unique('victim')}@example.com`;
    const user = await app.strapi.db.query(USER).create({ data: { username: unique('u'), email: victim, provider: 'local', confirmed: false } });
    await app.strapi.db.query(CONTACT).create({ data: { name: 'Victim', email: victim, message: 'Mine only', consent: true, inboxStatus: 'new' } });
    const subject = await privacy().subjectFor({ userId: user.id });
    assert.deepEqual(subject.emails, []);
    await privacy().eraseFor(subject);
    assert.equal(await app.strapi.db.query(CONTACT).count({ where: { email: victim } }), 1);
  });
});

describe('admin: requests by email', () => {
  it('super admins export and erase an address; others are refused', async () => {
    const session = await magicLinkSession();
    await leaveTraces(session.user.email, session.user.id);
    const superAdmin = await adminSession('strapi-super-admin');
    const editor = await adminSession('strapi-editor');
    const email = session.user.email;

    assert.equal((await api.post('/admin/privacy/export', { email })).status, 401);
    assert.equal((await api.post('/admin/privacy/export', { email }, { token: editor })).status, 403);
    assert.equal((await api.post('/admin/privacy/erase', { email, confirm: email }, { token: editor })).status, 403);
    // The address goes in the body, never in a URL (proxy and access logs keep URLs).
    assert.ok([404, 405].includes((await api.get(`/admin/privacy/export?email=${email}`, { token: superAdmin })).status));

    const exported = await api.post('/admin/privacy/export', { email: email.toUpperCase() }, { token: superAdmin });
    assert.equal(exported.status, 200);
    assert.equal(exported.body.data.account.user.id, session.user.id);
    assert.equal(exported.body.data.contactMessages.length, 1);

    // A visitor without an account: their messages only.
    const visitor = `${unique('visitor')}@example.com`;
    await app.strapi.db.query(LEAD).create({ data: { email: visitor, location: 'hero' } });
    const visitorExport = await api.post('/admin/privacy/export', { email: visitor }, { token: superAdmin });
    assert.equal(visitorExport.body.data.account, null);
    assert.equal(visitorExport.body.data.leadFormSubmissions.length, 1);

    assert.equal((await api.post('/admin/privacy/erase', { email }, { token: superAdmin })).status, 400, 'confirm is required');
    const erased = await api.post('/admin/privacy/erase', { email, confirm: email }, { token: superAdmin });
    assert.equal(erased.status, 200, JSON.stringify(erased.body));
    assert.equal(erased.body.data.account, true);
    assert.equal(await app.strapi.db.query(USER).findOne({ where: { id: session.user.id } }), null);
    assert.equal(await app.strapi.db.query(CONTACT).count({ where: { email: { $eqi: email } } }), 0);
  });
});

describe('retention', () => {
  const backdate = async (table: string, id: number, days: number) =>
    app.strapi.db.connection(table).where({ id }).update({ created_at: new Date(Date.now() - days * 86_400_000) });

  it('deletes contact messages and lead submissions past CONTACT_RETENTION_DAYS, and old consent records', async () => {
    const contact = app.strapi.config.get('contact');
    const consent = app.strapi.config.get('consent');
    const old = await app.strapi.db.query(CONTACT).create({ data: { name: 'Old', email: 'old@example.com', message: 'old', consent: true, inboxStatus: 'answered' } });
    const recent = await app.strapi.db.query(CONTACT).create({ data: { name: 'New', email: 'new@example.com', message: 'new', consent: true, inboxStatus: 'new' } });
    const oldLead = await app.strapi.db.query(LEAD).create({ data: { email: 'old@example.com' } });
    const oldConsent = await app.strapi.db.query(CONSENT).create({ data: { consentId: 'abcdefgh1', policyVersion: 1, preferences: false, analytics: false, marketing: false } });
    await backdate('contact_messages', old.id, 400);
    await backdate('contact_messages', recent.id, 10);
    await backdate('lead_form_submissions', oldLead.id, 400);
    await backdate('consent_records', oldConsent.id, 400);

    try {
      // 0 keeps them forever.
      app.strapi.config.set('contact', { ...contact, retentionDays: 0 });
      app.strapi.config.set('consent', { ...consent, retentionDays: 0 });
      assert.deepEqual(await app.strapi.service('api::privacy.privacy').purgeExpired(), { contactMessages: 0, leadFormSubmissions: 0, consentRecords: 0 });

      app.strapi.config.set('contact', { ...contact, retentionDays: 365 });
      app.strapi.config.set('consent', { ...consent, retentionDays: 395 });
      const counts = await app.strapi.service('api::privacy.privacy').purgeExpired();
      assert.ok(counts.contactMessages >= 1 && counts.leadFormSubmissions >= 1 && counts.consentRecords >= 1, JSON.stringify(counts));
      assert.equal(await app.strapi.db.query(CONTACT).findOne({ where: { id: old.id } }), null);
      assert.ok(await app.strapi.db.query(CONTACT).findOne({ where: { id: recent.id } }));
      assert.equal(await app.strapi.db.query(LEAD).findOne({ where: { id: oldLead.id } }), null);
      assert.equal(await app.strapi.db.query(CONSENT).findOne({ where: { id: oldConsent.id } }), null);
    } finally {
      app.strapi.config.set('contact', contact);
      app.strapi.config.set('consent', consent);
    }
  });

  it('runs daily as a Strapi cron job (CRON_ENABLED)', () => {
    const jobs = app.strapi.cron.jobs as Array<{ name: string }>;
    assert.ok(jobs.some((job) => job.name === 'privacyRetention'), jobs.map((job) => job.name).join(', '));
  });
});
