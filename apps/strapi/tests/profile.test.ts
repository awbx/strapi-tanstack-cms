/**
 * `PUT /auth/profile` (auth-extras) and the profile on the session
 * (`GET /auth/me`): Strapi in-process on a temp SQLite file, over HTTP.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const USER = 'plugin::users-permissions.user';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let seq = 0;
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq += 1)}`;
const phone = () => `+2126${String(10_000_000 + Math.floor(Math.random() * 89_999_999)).slice(0, 8)}`;

/** A new user signed in with a phone OTP (signs up on first verify). */
async function signUp() {
  const phoneNumber = phone();
  assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber })).status, 204);
  const otp = await api.get(`/api/auth/phone/dev/last-otp?phoneNumber=${encodeURIComponent(phoneNumber)}`);
  const res = await api.post('/api/auth/phone/verify', { phoneNumber, code: otp.body.code });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as { jwt: string; user: { id: number; username: string } };
}

const put = (body: unknown, token?: string) => api.request('PUT', '/api/auth/profile', { body, token });
const stored = (id: number) => app.strapi.db.query(USER).findOne({ where: { id } });
const fieldErrors = (res: { body: { error?: { details?: { errors?: Array<{ path: string[] }> } } } }) =>
  (res.body?.error?.details?.errors ?? []).map((e) => e.path.join('.'));

before(async () => {
  app = await startStrapi();
  api = client(app.url);
});

after(async () => {
  await app?.stop();
});

describe('PUT /auth/profile', () => {
  it("updates the signed-in user's own profile, step by step", async () => {
    const session = await signUp();
    const username = unique('ada');
    const about = await put({ firstName: '  Ada ', lastName: 'Lovelace', username }, session.jwt);
    assert.equal(about.status, 200, JSON.stringify(about.body));
    assert.equal(about.body.user.firstName, 'Ada');
    assert.equal(about.body.user.username, username);
    assert.equal(about.body.user.profileCompletedAt, null);

    const work = await put({ jobTitle: 'Engineer', company: '', teamSize: 'small' }, session.jwt);
    assert.equal(work.status, 200, JSON.stringify(work.body));
    assert.equal(work.body.user.company, null);
    assert.equal(work.body.user.teamSize, 'small');

    const prefs = await put({ language: 'fr', newsletter: true, interests: ['technology', 'community', 'technology'] }, session.jwt);
    assert.equal(prefs.status, 200, JSON.stringify(prefs.body));
    assert.deepEqual(prefs.body.user.interests, ['technology', 'community']);

    // The session carries the profile; /users/me (private fields) does not.
    const me = await api.get('/api/auth/me', { token: session.jwt });
    assert.equal(me.body.user.jobTitle, 'Engineer');
    assert.equal(me.body.user.language, 'fr');
    assert.equal(me.body.user.newsletter, true);
    const usersMe = await api.get('/api/users/me', { token: session.jwt });
    assert.equal(usersMe.status, 200);
    assert.equal(usersMe.body.firstName, undefined);
    assert.equal(usersMe.body.profileCompletedAt, undefined);
  });

  it('sets profileCompletedAt on completion only when every required field holds, once', async () => {
    const session = await signUp();
    const early = await put({ firstName: 'Grace', complete: true }, session.jwt);
    assert.equal(early.status, 400);
    assert.deepEqual(fieldErrors(early).sort(), ['language', 'lastName'].sort());
    // All or nothing: the refused request saved nothing.
    const refused = await stored(session.user.id);
    assert.equal(refused.profileCompletedAt, null);
    assert.equal(refused.firstName, null);

    const done = await put({ firstName: 'Grace', lastName: 'Hopper', language: 'en', complete: true }, session.jwt);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const completedAt = done.body.user.profileCompletedAt;
    assert.ok(completedAt && !Number.isNaN(Date.parse(completedAt)), completedAt);

    // Editing later keeps the first completion time.
    const again = await put({ jobTitle: 'Admiral', complete: true }, session.jwt);
    assert.equal(again.status, 200);
    assert.equal(again.body.user.profileCompletedAt, completedAt);
    assert.equal(again.body.user.jobTitle, 'Admiral');
  });

  it('refuses protected fields and leaves the user unchanged', async () => {
    const session = await signUp();
    const before = await stored(session.user.id);
    for (const body of [
      { role: 1 },
      { email: 'taken@example.com' },
      { confirmed: false },
      { blocked: true },
      { provider: 'google' },
      { password: 'new password!' },
      { profileCompletedAt: '2020-01-01T00:00:00.000Z' },
    ]) {
      const res = await put({ firstName: 'Mallory', ...body }, session.jwt);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    const after = await stored(session.user.id);
    assert.equal(after.firstName, null);
    assert.equal(after.email, before.email);
    assert.equal(after.blocked, before.blocked);
    assert.equal(after.confirmed, before.confirmed);
    assert.equal(after.provider, before.provider);
    assert.equal(after.profileCompletedAt, null);
  });

  it("cannot update another user's profile", async () => {
    const victim = await signUp();
    const attacker = await signUp();
    // No id in the route, and the body cannot name one.
    for (const body of [{ id: victim.user.id, firstName: 'Pwned' }, { documentId: 'x', firstName: 'Pwned' }]) {
      assert.equal((await put(body, attacker.jwt)).status, 400);
    }
    // users-permissions' own user update is not granted to signed-in users.
    const viaUsers = await api.request('PUT', `/api/users/${victim.user.id}`, { body: { firstName: 'Pwned' }, token: attacker.jwt });
    assert.equal(viaUsers.status, 403);
    assert.equal((await stored(victim.user.id)).firstName, null);
  });

  it('validates fields with field errors in Strapi format', async () => {
    const session = await signUp();
    const res = await put({ firstName: ' ', language: 'de', interests: ['cooking'], teamSize: '2-10', username: 'ab' }, session.jwt);
    assert.equal(res.status, 400);
    assert.equal(res.body.error.name, 'ValidationError');
    assert.deepEqual(new Set(fieldErrors(res).map((path: string) => path.split('.')[0])), new Set(['firstName', 'language', 'interests', 'teamSize', 'username']));
  });

  it('keeps usernames unique (case-insensitive)', async () => {
    const first = await signUp();
    const second = await signUp();
    const name = unique('Taken');
    assert.equal((await put({ username: name }, first.jwt)).status, 200);
    const clash = await put({ username: name.toLowerCase() }, second.jwt);
    assert.equal(clash.status, 400);
    assert.deepEqual(fieldErrors(clash), ['username']);
    // Changing only the case of one's own username is fine.
    assert.equal((await put({ username: name.toUpperCase() }, first.jwt)).status, 200);
  });

  it('needs a session', async () => {
    assert.ok([401, 403].includes((await put({ firstName: 'Anon' })).status));
    assert.ok([401, 403].includes((await put({ firstName: 'Anon' }, 'not-a-jwt')).status));
  });
});
