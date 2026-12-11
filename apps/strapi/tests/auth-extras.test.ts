/**
 * auth-extras integration tests: Strapi in-process on a temp SQLite file,
 * everything over HTTP. Config: config/env/test/plugins.ts.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi, type MockProfile } from './harness.ts';

const VERIFICATION = 'plugin::auth-extras.auth-verification';
const IDENTITY = 'plugin::auth-extras.auth-identity';
const USER = 'plugin::users-permissions.user';
const ROLE = 'plugin::users-permissions.role';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let seq = 0;
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq += 1)}`;
const email = () => `${unique('user')}@example.com`;
/** A valid Moroccan mobile number, different each call. */
const phone = () => `+2126${String(10_000_000 + Math.floor(Math.random() * 89_999_999)).slice(0, 8)}`;

const mailbox = (): Array<{ email: string; url: string; token: string }> =>
  app.strapi.config.get('plugin::auth-extras').magicLink.sendMagicLink.sent;
const lastLinkTo = (address: string) => {
  const mail = mailbox().filter((m) => m.email === address).at(-1);
  assert.ok(mail, `no magic link sent to ${address}`);
  return mail;
};
const rows = (where: Record<string, unknown>) => app.strapi.db.query(VERIFICATION).findMany({ where });

async function magicLinkSignIn(address: string, opts: { token?: string } = {}) {
  assert.equal((await api.post('/api/auth/magic-link/send', { email: address }, opts)).status, 204);
  const res = await api.post('/api/auth/magic-link/verify', { token: lastLinkTo(address).token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as { jwt: string; refreshToken: string; user: { id: number; email: string } };
}

async function lastOtp(phoneNumber: string) {
  const res = await api.get(`/api/auth/phone/dev/last-otp?phoneNumber=${encodeURIComponent(phoneNumber)}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.code as string;
}

async function phoneSignIn(phoneNumber = phone()) {
  assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber })).status, 204);
  const res = await api.post('/api/auth/phone/verify', { phoneNumber, code: await lastOtp(phoneNumber) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as { jwt: string; refreshToken: string; user: { id: number; email: string; phoneNumber: string } };
}

const RELAY = (provider: string) => `http://client.test/api/oauth/${provider}/callback`;

/**
 * Full grant round-trip against the mock provider, then the (overridden)
 * callback. `relay` plays the client's server: it holds Strapi's session
 * cookie and forwards the provider's return (`redirect_uri`, on the client)
 * to `/api/connect/:provider/callback`. The browser only follows redirects
 * between the client and the provider.
 */
async function oauthRoundTrip(provider: string, profile: MockProfile) {
  app.oauth.state.nextProfile = profile;
  const relay = client(app.url);
  const start = await relay.get(`/api/connect/${provider}`);
  assert.equal(start.status, 302, JSON.stringify(start.body));
  assert.equal(new URL(start.location!).searchParams.get('redirect_uri'), RELAY(provider));
  const authorize = await fetch(start.location!, { redirect: 'manual' });
  assert.equal(authorize.status, 302);
  const back = new URL(authorize.headers.get('location')!);
  assert.equal(`${back.origin}${back.pathname}`, RELAY(provider), 'the provider returns to the client');
  return { relay, back };
}

async function oauthSignIn(provider: string, profile: MockProfile, token?: string) {
  const { relay, back } = await oauthRoundTrip(provider, profile);
  const connected = await relay.get(`/api/connect/${provider}/callback${back.search}`);
  assert.equal(connected.status, 302);
  assert.ok(connected.location!.startsWith(`http://client.test/auth/callback/${provider}`), connected.location!);
  assert.ok(!new URL(connected.location!).searchParams.get('error'), connected.location!);
  const callback = await relay.get(`/api/auth/${provider}/callback`, { token });
  return { ...callback, browser: relay };
}

const errorCode = (res: { body: { error?: { details?: { code?: string } } } }) => res.body?.error?.details?.code;

before(async () => {
  app = await startStrapi({
    // Routes guarded by `can`, on the auth-identity type (owner field: `user`).
    beforeListen(strapi) {
      const can = (action: string) => ({
        name: 'plugin::auth-extras.can',
        config: { resource: 'identity', action, uid: IDENTITY, ownerField: 'user' },
      });
      strapi.server.routes({
        type: 'content-api',
        routes: [
          {
            method: 'GET',
            path: '/test/identities',
            config: { policies: [can('read')] },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            handler: async (ctx: any) => {
              ctx.body = { data: await strapi.documents(IDENTITY).findMany({ populate: { user: { fields: ['id'] } } }) };
            },
          },
          {
            method: 'GET',
            path: '/test/identities/:id',
            config: { policies: [can('read')] },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            handler: async (ctx: any) => {
              const data = await strapi.documents(IDENTITY).findOne({ documentId: ctx.params.id });
              if (!data) return ctx.notFound();
              ctx.body = { data };
            },
          },
        ],
      });
    },
  });
  api = client(app.url);
});

after(async () => {
  await app?.stop();
});

describe('magic link', () => {
  it('stores only a hash of the token and signs up on first verify', async () => {
    const address = email();
    assert.equal((await api.post('/api/auth/magic-link/send', { email: address.toUpperCase() })).status, 204);
    const { token, url } = lastLinkTo(address);
    assert.ok(url.startsWith('http://client.test/auth/magic-link?token='));
    const [row] = await rows({ identifier: address });
    assert.match(row.tokenHash, /^[0-9a-f]{64}$/);
    assert.notEqual(row.tokenHash, token);
    assert.ok(!row.tokenHash.includes(token));

    const res = await api.post('/api/auth/magic-link/verify', { token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.email, address);
    assert.equal(res.body.user.confirmed, true);
    assert.ok(res.body.jwt && res.body.refreshToken);
    assert.equal(res.body.user.password, undefined);
  });

  it('is single-use', async () => {
    const address = email();
    await magicLinkSignIn(address);
    const again = await api.post('/api/auth/magic-link/verify', { token: lastLinkTo(address).token });
    assert.equal(again.status, 400);
    assert.equal(errorCode(again), 'INVALID_TOKEN');
  });

  it('expires', async () => {
    const address = email();
    await api.post('/api/auth/magic-link/send', { email: address });
    await app.strapi.db.query(VERIFICATION).updateMany({ where: { identifier: address }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await api.post('/api/auth/magic-link/verify', { token: lastLinkTo(address).token });
    assert.equal(res.status, 400);
    assert.equal(errorCode(res), 'INVALID_TOKEN');
  });

  it('a new link replaces the previous one', async () => {
    const address = email();
    await api.post('/api/auth/magic-link/send', { email: address });
    const first = lastLinkTo(address).token;
    await api.post('/api/auth/magic-link/send', { email: address });
    assert.equal((await api.post('/api/auth/magic-link/verify', { token: first })).status, 400);
    assert.equal((await api.post('/api/auth/magic-link/verify', { token: lastLinkTo(address).token })).status, 200);
  });

  it('only passes relative callback paths', async () => {
    const address = email();
    assert.equal((await api.post('/api/auth/magic-link/send', { email: address, callbackURL: 'https://evil.test/x' })).status, 400);
    assert.equal((await api.post('/api/auth/magic-link/send', { email: address, callbackURL: '/account' })).status, 204);
    assert.equal(new URL(lastLinkTo(address).url).searchParams.get('callbackURL'), '/account');
  });

  it('signs in to the existing user with that email and confirms it', async () => {
    const address = email();
    const authenticated = await app.strapi.db.query(ROLE).findOne({ where: { type: 'member' } });
    const existing = await app.strapi.db.query(USER).create({
      data: { username: unique('pw'), email: address, provider: 'local', confirmed: false, blocked: false, role: authenticated.id },
    });
    const session = await magicLinkSignIn(address);
    assert.equal(session.user.id, existing.id);
    assert.equal((await app.strapi.db.query(USER).findOne({ where: { id: existing.id } })).confirmed, true);
  });

  it('rate-limits sends per email', async () => {
    const address = email();
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await api.post('/api/auth/magic-link/send', { email: address })).status, 204);
    }
    const limited = await api.post('/api/auth/magic-link/send', { email: address });
    assert.equal(limited.status, 429);
    assert.equal(errorCode(limited), 'RATE_LIMITED');
    assert.equal(mailbox().filter((m) => m.email === address).length, 3);
  });

  it('rate-limits sends per IP', async () => {
    const address = email();
    await api.post('/api/auth/magic-link/send', { email: address });
    const [{ ip }] = await rows({ identifier: address });
    assert.ok(ip);
    // Fill this IP's budget (50 per window in the test config) with other identifiers.
    const filler = Array.from({ length: 50 }, (_, i) => ({
      type: 'magic_link',
      identifier: `filler-${i}@example.com`,
      tokenHash: `filler-${i}`,
      expiresAt: new Date(Date.now() + 60_000),
      ip,
    }));
    await app.strapi.db.query(VERIFICATION).createMany({ data: filler });
    try {
      const limited = await api.post('/api/auth/magic-link/send', { email: email() });
      assert.equal(limited.status, 429);
      assert.equal(errorCode(limited), 'RATE_LIMITED');
    } finally {
      await app.strapi.db.query(VERIFICATION).deleteMany({ where: { identifier: { $startsWith: 'filler-' } } });
    }
  });
});

describe('phone OTP', () => {
  it('stores only a hash of the code and signs up on first verify', async () => {
    const phoneNumber = phone();
    assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber })).status, 204);
    const code = await lastOtp(phoneNumber);
    assert.match(code, /^\d{6}$/);
    const [row] = await rows({ identifier: phoneNumber });
    assert.match(row.tokenHash, /^[0-9a-f]{64}$/);
    assert.ok(!row.tokenHash.includes(code));

    const res = await api.post('/api/auth/phone/verify', { phoneNumber, code });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.phoneNumber, phoneNumber);
    assert.ok(res.body.jwt && res.body.refreshToken);

    const again = await api.post('/api/auth/phone/verify', { phoneNumber, code });
    assert.equal(again.status, 400);
    assert.equal(errorCode(again), 'INVALID_CODE');
  });

  it('signs in to the same user next time', async () => {
    const first = await phoneSignIn();
    const second = await phoneSignIn(first.user.phoneNumber);
    assert.equal(second.user.id, first.user.id);
  });

  it('allows 5 attempts per code', async () => {
    const phoneNumber = phone();
    await api.post('/api/auth/phone/send-otp', { phoneNumber });
    const code = await lastOtp(phoneNumber);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const res = await api.post('/api/auth/phone/verify', { phoneNumber, code: wrong });
      assert.equal(res.status, 400);
      assert.equal(errorCode(res), 'INVALID_CODE');
    }
    const blocked = await api.post('/api/auth/phone/verify', { phoneNumber, code });
    assert.equal(blocked.status, 429);
    assert.equal(errorCode(blocked), 'TOO_MANY_ATTEMPTS');
  });

  it('expires', async () => {
    const phoneNumber = phone();
    await api.post('/api/auth/phone/send-otp', { phoneNumber });
    await app.strapi.db.query(VERIFICATION).updateMany({ where: { identifier: phoneNumber }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await api.post('/api/auth/phone/verify', { phoneNumber, code: await lastOtp(phoneNumber) });
    assert.equal(res.status, 400);
    assert.equal(errorCode(res), 'INVALID_CODE');
  });

  it('rejects numbers that are not E.164', async () => {
    assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber: '0612345678' })).status, 400);
    assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber: '+10000000000' })).status, 400);
  });

  it('rate-limits sends per number', async () => {
    const phoneNumber = phone();
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber })).status, 204);
    }
    assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber })).status, 429);
  });
});

describe('sessions', () => {
  it('magic link and OTP sessions work with /auth/refresh and /auth/logout', async () => {
    for (const session of [await magicLinkSignIn(email()), await phoneSignIn()]) {
      const me = await api.get('/api/users/me', { token: session.jwt });
      assert.equal(me.status, 200, JSON.stringify(me.body));
      assert.equal(me.body.id, session.user.id);

      const refreshed = await api.post('/api/auth/refresh', { refreshToken: session.refreshToken });
      assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
      assert.ok(refreshed.body.jwt && refreshed.body.refreshToken);
      assert.equal((await api.get('/api/users/me', { token: refreshed.body.jwt })).status, 200);

      const sessions = await api.get('/api/auth/sessions', { token: refreshed.body.jwt });
      assert.equal(sessions.status, 200);
      assert.ok(sessions.body.data.length >= 1);

      const out = await api.post('/api/auth/logout', { refreshToken: refreshed.body.refreshToken }, { token: refreshed.body.jwt });
      assert.equal(out.status, 200, JSON.stringify(out.body));
      assert.equal((await api.post('/api/auth/refresh', { refreshToken: refreshed.body.refreshToken })).status, 401);
    }
  });
});

describe('account linking (mock OAuth provider)', () => {
  it('signs up a new user and signs in again with the same identity', async () => {
    const profile = { id: unique('g'), email: email(), emailVerified: true };
    const first = await oauthSignIn('mock', profile);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.ok(first.body.jwt && first.body.refreshToken);
    assert.equal(first.body.user.email, profile.email);

    const second = await oauthSignIn('mock', { ...profile, email: email() });
    assert.equal(second.status, 200);
    assert.equal(second.body.user.id, first.body.user.id, 'identity (provider id) wins over the email');
  });

  it('links a verified email from a trusted provider to the existing account', async () => {
    const address = email();
    const existing = await magicLinkSignIn(address);
    const res = await oauthSignIn('mock', { id: unique('g'), email: address, emailVerified: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.id, existing.user.id);
    const identities = await api.get('/api/auth/identities', { token: res.body.jwt });
    assert.deepEqual(identities.body.data.map((i: { provider: string }) => i.provider).sort(), ['magic_link', 'mock']);
  });

  it('refuses an unverified email ("sign in to link")', async () => {
    const address = email();
    await magicLinkSignIn(address);
    const res = await oauthSignIn('mock', { id: unique('g'), email: address, emailVerified: false });
    assert.equal(res.status, 400);
    assert.equal(errorCode(res), 'ACCOUNT_EXISTS');
  });

  it('refuses an untrusted provider ("sign in to link")', async () => {
    const address = email();
    await magicLinkSignIn(address);
    const res = await oauthSignIn('untrusted', { id: unique('u'), email: address, emailVerified: true });
    assert.equal(res.status, 400);
    assert.equal(errorCode(res), 'ACCOUNT_EXISTS');
  });

  it('a signed-in user links any provider to the account', async () => {
    const address = email();
    const session = await magicLinkSignIn(address);
    const res = await oauthSignIn('untrusted', { id: unique('u'), email: address, emailVerified: false }, session.jwt);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.id, session.user.id);
  });

  it("the provider returns to the client's relay, and the code is exchanged with the same redirect_uri", async () => {
    const before = app.oauth.state.redirectUris.length;
    const res = await oauthSignIn('mock', { id: unique('g'), email: email(), emailVerified: true });
    // The mock's /token refuses a code whose redirect_uri differs from /authorize's.
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(app.oauth.state.redirectUris.slice(before), [RELAY('mock')]);
  });

  it('refuses a provider return without the session that started it, or with another state', async () => {
    const { back } = await oauthRoundTrip('mock', { id: unique('g'), email: email(), emailVerified: true });
    // Another session (an attacker's return URL replayed in a victim's browser).
    const other = client(app.url);
    const noSession = await other.get(`/api/connect/mock/callback${back.search}`);
    assert.equal(noSession.status, 302);
    assert.equal(new URL(noSession.location!).searchParams.get('error'), 'oauth_error');
    assert.equal((await other.get('/api/auth/mock/callback')).status, 400);

    const { relay, back: second } = await oauthRoundTrip('mock', { id: unique('g'), email: email(), emailVerified: true });
    const forged = new URLSearchParams(second.search);
    forged.set('state', 'forged');
    const mismatch = await relay.get(`/api/connect/mock/callback?${forged}`);
    assert.equal(new URL(mismatch.location!).searchParams.get('error'), 'oauth_error');
    assert.equal((await relay.get('/api/auth/mock/callback')).status, 400);
  });

  it('the provider session is single-use', async () => {
    const res = await oauthSignIn('mock', { id: unique('g'), email: email(), emailVerified: true });
    assert.equal(res.status, 200);
    const replay = await res.browser.get('/api/auth/mock/callback');
    assert.equal(replay.status, 400);
  });
});

describe('session user (GET /auth/me)', () => {
  it("carries the role's type and name only, without role.find", async () => {
    const session = await magicLinkSignIn(email());
    const me = await api.get('/api/auth/me', { token: session.jwt });
    assert.equal(me.status, 200, JSON.stringify(me.body));
    assert.equal(me.body.user.id, session.user.id);
    assert.deepEqual(me.body.user.role, { type: 'member', name: 'Member' });
    assert.equal(me.body.user.password, undefined);

    // users-permissions' own /users/me still drops the role (role.find is not granted).
    const usersMe = await api.get('/api/users/me?populate=role', { token: session.jwt });
    assert.equal(usersMe.status, 200);
    assert.equal(usersMe.body.role, undefined);
  });

  it('needs a session', async () => {
    assert.ok([401, 403].includes((await api.get('/api/auth/me')).status));
  });
});

describe("users-permissions' session routes for every role", () => {
  it('are granted at boot even when the database predates them (no getSessions on authenticated)', async () => {
    const permissions = app.strapi.db.query('plugin::users-permissions.permission');
    const roles = await app.strapi.db.query('plugin::users-permissions.role').findMany({});
    const stripped = ['auth.getSessions', 'auth.revokeSession', 'auth.logout', 'user.me'].map(
      (name) => `plugin::users-permissions.${name}`,
    );
    // A database set up before Strapi had these routes: no role has them.
    await permissions.deleteMany({ where: { action: { $in: stripped }, role: { id: { $in: roles.map((r: { id: number }) => r.id) } } } });
    const before = await phoneSignIn();
    assert.equal((await api.get('/api/auth/sessions', { token: before.jwt })).status, 403);

    await app.requireDist('src/plugins/auth-extras/server/bootstrap.js').default({ strapi: app.strapi });

    const session = await phoneSignIn();
    const sessions = await api.get('/api/auth/sessions', { token: session.jwt });
    assert.equal(sessions.status, 200, JSON.stringify(sessions.body));
    assert.equal((await api.get('/api/users/me', { token: session.jwt })).status, 200);
    // Still nothing for anonymous visitors.
    assert.ok([401, 403].includes((await api.get('/api/auth/sessions')).status));
  });
});

describe('site content for every role (bootstrap seed)', () => {
  it('a signed-in member reads what the public reads, not 403', async () => {
    // The harness skips the seed (SKIP_SEED); run its permissions step.
    await app.requireDist('src/bootstrap.js').ensureContentPermissions();
    const session = await phoneSignIn();
    for (const url of ['/api/articles', '/api/events', '/api/global']) {
      const anonymous = await api.get(url);
      const member = await api.get(url, { token: session.jwt });
      assert.notEqual(anonymous.status, 403, `${url} anonymous: ${JSON.stringify(anonymous.body)}`);
      assert.notEqual(member.status, 403, `${url} member: ${JSON.stringify(member.body)}`);
      assert.equal(member.status, anonymous.status, url);
    }
    const authenticated = await app.strapi.db
      .query('plugin::users-permissions.role')
      .findOne({ where: { type: 'authenticated' }, populate: ['permissions'] });
    assert.ok(
      authenticated.permissions.some((p: { action: string }) => p.action === 'api::article.article.find'),
      'the authenticated role can list articles',
    );
  });
});

describe('emails point at the client', () => {
  // Whatever users-permissions sends, kept here instead of the email provider.
  const sent: Array<{ to: string; text?: string; html?: string }> = [];
  let restore = () => {};
  before(() => {
    const provider = app.strapi.plugin('email').provider;
    const original = provider.send;
    provider.send = async (message: { to: string; text?: string; html?: string }) => {
      sent.push(message);
    };
    restore = () => {
      provider.send = original;
    };
  });
  after(() => restore());
  const lastTo = (address: string) => {
    const message = sent.filter((m) => m.to === address).at(-1);
    assert.ok(message, `no email sent to ${address}`);
    return `${message.text ?? ''}\n${message.html ?? ''}`;
  };

  it('sets the reset page and the confirmation landing in the advanced settings', async () => {
    const advanced = await app.strapi.store({ type: 'plugin', name: 'users-permissions', key: 'advanced' }).get();
    assert.equal(advanced.email_reset_password, 'http://client.test/auth/reset-password');
    assert.equal(advanced.email_confirmation_redirection, 'http://client.test/auth/sign-in?confirmed=1');
  });

  it('confirmation and reset emails link to the client', async () => {
    const address = email();
    const registered = await api.post('/api/auth/local/register', { username: unique('pw'), email: address, password: 'correct horse 1' });
    assert.equal(registered.status, 200, JSON.stringify(registered.body));

    // Confirmation: through the client's BFF proxy, which relays Strapi's redirect.
    const confirmation = lastTo(address).match(/(http[^\s"'<>]*\/api\/strapi\/auth\/email-confirmation)\?confirmation=([0-9a-f]+)/);
    assert.ok(confirmation, lastTo(address));
    assert.equal(confirmation[1], 'http://client.test/api/strapi/auth/email-confirmation');
    const confirmed = await api.get(`/api/auth/email-confirmation?confirmation=${confirmation[2]}`);
    assert.equal(confirmed.status, 302);
    assert.equal(confirmed.location, 'http://client.test/auth/sign-in?confirmed=1');

    assert.equal((await api.post('/api/auth/forgot-password', { email: address })).status, 200);
    const reset = lastTo(address).match(/(http[^\s"'<>?]*)\?code=([0-9a-f]+)/);
    assert.ok(reset, lastTo(address));
    assert.equal(reset[1], 'http://client.test/auth/reset-password');
    const signedIn = await api.post('/api/auth/reset-password', { code: reset[2], password: 'new horse 22', passwordConfirmation: 'new horse 22' });
    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
  });
});

describe('adding a phone or an email', () => {
  it('adds a verified phone to the signed-in user', async () => {
    const session = await magicLinkSignIn(email());
    const phoneNumber = phone();
    assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber }, { token: session.jwt })).status, 204);
    const res = await api.post('/api/auth/phone/link', { phoneNumber, code: await lastOtp(phoneNumber) }, { token: session.jwt });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.phoneNumber, phoneNumber);
    assert.equal((await phoneSignIn(phoneNumber)).user.id, session.user.id);
  });

  it("refuses another account's phone", async () => {
    const owner = await phoneSignIn();
    const other = await magicLinkSignIn(email());
    const phoneNumber = owner.user.phoneNumber;
    await api.post('/api/auth/phone/send-otp', { phoneNumber }, { token: other.jwt });
    const res = await api.post('/api/auth/phone/link', { phoneNumber, code: await lastOtp(phoneNumber) }, { token: other.jwt });
    assert.equal(res.status, 400);
    assert.equal(errorCode(res), 'ALREADY_LINKED');
  });

  it('sets a verified email on a phone-only user', async () => {
    const session = await phoneSignIn();
    assert.match(session.user.email, /@phone\.invalid$/);
    const address = email();
    await api.post('/api/auth/magic-link/send', { email: address, purpose: 'link' }, { token: session.jwt });
    const res = await api.post('/api/auth/magic-link/link', { token: lastLinkTo(address).token }, { token: session.jwt });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.email, address);
    assert.equal((await magicLinkSignIn(address)).user.id, session.user.id);
  });

  it('needs a signed-in user', async () => {
    // users-permissions answers 401 or 403 depending on the public role's other grants.
    assert.ok([401, 403].includes((await api.post('/api/auth/phone/link', { phoneNumber: phone(), code: '123456' })).status));
    assert.ok([401, 403].includes((await api.get('/api/auth/identities')).status));
  });
});

describe('can policy (own vs any)', () => {
  it('members read their own documents only; reviewers read any', async () => {
    const alice = await phoneSignIn();
    const bob = await phoneSignIn();
    const [bobIdentity] = (await api.get('/api/auth/identities', { token: bob.jwt })).body.data;

    const list = await api.get('/api/test/identities', { token: alice.jwt });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.ok(list.body.data.length >= 1);
    assert.ok(list.body.data.every((identity: { user: { id: number } }) => identity.user.id === alice.user.id));

    const foreign = await api.get(`/api/test/identities/${bobIdentity.documentId}`, { token: alice.jwt });
    assert.equal(foreign.status, 403);
    assert.equal((await api.get(`/api/test/identities/${bobIdentity.documentId}`, { token: bob.jwt })).status, 200);

    const reviewerRole = await app.strapi.db.query(ROLE).findOne({ where: { type: 'reviewer' } });
    await app.strapi.db.query(USER).update({ where: { id: alice.user.id }, data: { role: reviewerRole.id } });
    assert.equal((await api.get(`/api/test/identities/${bobIdentity.documentId}`, { token: alice.jwt })).status, 200);
    const all = await api.get('/api/test/identities', { token: alice.jwt });
    assert.ok(all.body.data.some((identity: { user: { id: number } }) => identity.user.id === bob.user.id));
  });

  it('roles without a grant and anonymous users are refused', async () => {
    const carol = await phoneSignIn();
    const authenticatedRole = await app.strapi.db.query(ROLE).findOne({ where: { type: 'authenticated' } });
    await app.strapi.db.query(USER).update({ where: { id: carol.user.id }, data: { role: authenticatedRole.id } });
    assert.equal((await api.get('/api/test/identities', { token: carol.jwt })).status, 403);
    assert.equal((await api.get('/api/test/identities')).status, 401);
  });

  it('code-defined roles are synced into users-permissions', async () => {
    const roles = await app.strapi.db.query(ROLE).findMany({ where: { type: { $in: ['member', 'reviewer'] } } });
    assert.deepEqual(roles.map((r: { name: string }) => r.name).sort(), ['Member', 'Reviewer']);
  });
});

describe('boot checks', () => {
  // The compiled plugin code, with a stand-in for the parts of Strapi it reads.
  const load = () => app.requireDist('src/plugins/auth-extras/server/register.js');
  const builder = () => app.requireDist('src/plugins/auth-extras/builder.js');
  const fakeStrapi = (overrides: Record<string, unknown> = {}) => {
    const values: Record<string, unknown> = {
      'plugin::users-permissions.jwtManagement': 'refresh',
      'plugin::users-permissions.jwtSecret': 'secret',
      'plugin::email.provider': 'nodemailer',
      ...overrides,
    };
    return {
      config: { get: (key: string, fallback?: unknown) => (key in values ? values[key] : fallback) },
      plugin: () => ({ service: () => ({ get: (name: string) => (name === 'google' ? {} : undefined) }) }),
      log: { warn() {} },
    };
  };

  it('fails when an enabled method is missing its secret or config', () => {
    const { assertConfig } = load();
    const { strapiAuth, magicLink, phoneNumber, consoleSms } = builder();
    const ok = strapiAuth({ clientURL: 'http://client.test', socialProviders: { google: { clientId: 'id', clientSecret: 's' } } });
    assert.doesNotThrow(() => assertConfig(ok, fakeStrapi()));

    const cases: Array<[unknown, Record<string, unknown>, RegExp]> = [
      [strapiAuth({ clientURL: 'x', socialProviders: { google: { clientId: 'id' } } }), {}, /GOOGLE_CLIENT_SECRET/],
      [strapiAuth({ clientURL: 'x', socialProviders: { nope: { clientId: 'id', clientSecret: 's' } } }), {}, /not a users-permissions provider/],
      [strapiAuth({ plugins: [magicLink({ url: 'http://client.test/m' })] }), { 'plugin::email.provider': 'sendmail' }, /SMTP_HOST/],
      [strapiAuth({ plugins: [magicLink({ url: '/relative' })] }), {}, /CLIENT_URL/],
      [strapiAuth({}), { 'plugin::users-permissions.jwtManagement': 'legacy-support' }, /jwtManagement/],
      [strapiAuth({ plugins: [phoneNumber({})] }), {}, /sendOTP/],
    ];
    for (const [config, overrides, message] of cases) {
      assert.throws(() => assertConfig(config, fakeStrapi(overrides)), message);
    }

    const production = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.throws(() => assertConfig(strapiAuth({ plugins: [phoneNumber({ sendOTP: consoleSms() })] }), fakeStrapi()), /dev console adapter/);
    } finally {
      process.env.NODE_ENV = production;
    }
  });

  it('registers only enabled routes, and the dev OTP route never in production', () => {
    const { enabledRoutes } = load();
    const { strapiAuth, magicLink, phoneNumber, consoleSms } = builder();
    const paths = (config: unknown) => enabledRoutes(config).map((r: { path: string }) => r.path);

    assert.deepEqual(paths(strapiAuth({})), [
      '/auth/me',
      '/auth/identities',
      '/auth/identities/:documentId',
      '/auth/profile',
      // Your data: export, re-authentication, deletion (README "Personal data").
      '/auth/me/export',
      '/auth/me/reauth',
      '/auth/me/reauth',
      '/auth/me',
    ]);
    assert.ok(paths(strapiAuth({ plugins: [magicLink({ url: 'http://x' })] })).includes('/auth/magic-link/verify'));
    const withPhone = strapiAuth({ plugins: [phoneNumber({ sendOTP: consoleSms() })] });
    assert.ok(paths(withPhone).includes('/auth/phone/dev/last-otp'));

    const production = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.ok(!paths(withPhone).includes('/auth/phone/dev/last-otp'));
    } finally {
      process.env.NODE_ENV = production;
    }
  });
});
