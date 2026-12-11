/**
 * Regression tests for the auth security audit (A1, A2, A6, A7, A9, A10):
 * each test replays the attack over HTTP against Strapi in-process.
 * Config: config/env/test/plugins.ts (every method on, in-memory mailer).
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi, type MockProfile } from './harness.ts';

const USER = 'plugin::users-permissions.user';
const SESSION = 'admin::session';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let seq = 0;
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq += 1)}`;
const email = () => `${unique('sec')}@example.com`;
const phone = () => `+2126${String(10_000_000 + Math.floor(Math.random() * 89_999_999)).slice(0, 8)}`;
const PASSWORD = 'attacker chose this';

type Res = Awaited<ReturnType<ReturnType<typeof client>['post']>>;
const errorCode = (res: Res) => res.body?.error?.details?.code as string | undefined;

const authConfig = () => app.strapi.config.get('plugin::auth-extras');
const mailbox = (): Array<{ email: string; url: string; token: string }> => authConfig().magicLink.sendMagicLink.sent;
const lastLinkTo = (address: string) => {
  const mail = mailbox().filter((m) => m.email === address).at(-1);
  assert.ok(mail, `no magic link sent to ${address}`);
  return mail;
};
const stored = (id: number) => app.strapi.db.query(USER).findOne({ where: { id } });

async function magicLinkSignIn(address: string) {
  assert.equal((await api.post('/api/auth/magic-link/send', { email: address })).status, 204);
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
  return res.body as { jwt: string; refreshToken: string; user: { id: number; email: string } };
}

/** The attacker's password sign-up with someone else's address (never confirmed). */
async function preRegister(address: string) {
  const res = await api.post('/api/auth/local/register', { username: unique('mallory'), email: address, password: PASSWORD });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body as { user: { id: number }; jwt?: string; refreshToken?: string };
}

/** Grant round-trip against the mock OAuth provider, then the callback (as tests/auth-extras.test.ts). */
async function oauthSignIn(provider: string, profile: MockProfile, token?: string) {
  app.oauth.state.nextProfile = profile;
  const relay = client(app.url);
  const start = await relay.get(`/api/connect/${provider}`);
  assert.equal(start.status, 302, JSON.stringify(start.body));
  const authorize = await fetch(start.location!, { redirect: 'manual' });
  const back = new URL(authorize.headers.get('location')!);
  const connected = await relay.get(`/api/connect/${provider}/callback${back.search}`);
  assert.equal(connected.status, 302);
  return relay.get(`/api/auth/${provider}/callback`, { token });
}

/** Password sign-up without email confirmation (users-permissions setting and auth-extras config), for one test. */
async function withoutEmailConfirmation(run: () => Promise<void>) {
  const store = app.strapi.store({ type: 'plugin', name: 'users-permissions', key: 'advanced' });
  const advanced = await store.get();
  authConfig().emailAndPassword.requireEmailVerification = false;
  await store.set({ value: { ...advanced, email_confirmation: false } });
  try {
    await run();
  } finally {
    authConfig().emailAndPassword.requireEmailVerification = true;
    await store.set({ value: advanced });
  }
}

/** Makes the user's sessions look signed in `minutes` ago (as tests/privacy.test.ts). */
async function ageSessions(userId: number, minutes: number) {
  const rows = await app.strapi.db.query(SESSION).findMany({ where: { userId: String(userId) } });
  for (const row of rows) {
    const metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : (row.metadata ?? {});
    const loginAt = new Date(Date.now() - minutes * 60_000).toISOString();
    await app.strapi.db.query(SESSION).update({ where: { id: row.id }, data: { metadata: { ...metadata, loginAt, reauthAt: undefined } } });
  }
}

before(async () => {
  app = await startStrapi();
  api = client(app.url);
  // users-permissions' confirmation emails: kept away from the (absent) mail server.
  app.strapi.plugin('email').provider.send = async () => {};
});

after(async () => {
  await app?.stop();
});

describe('A1: a magic link adds its email only to the account that asked for it', () => {
  it("refuses a sign-in link at /link (the attacker's own sign-in link replayed in the victim's session)", async () => {
    const victim = await magicLinkSignIn(email());
    const attacker = email();
    // The attacker asks for a plain sign-in link to their own address…
    assert.equal((await api.post('/api/auth/magic-link/send', { email: attacker })).status, 204);
    // …and gets the victim's browser to exchange it at /link.
    const res = await api.post('/api/auth/magic-link/link', { token: lastLinkTo(attacker).token }, { token: victim.jwt });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(errorCode(res), 'INVALID_TOKEN');
    assert.equal((await stored(victim.user.id)).email, victim.user.email, "the victim's email is unchanged");
  });

  it('refuses a link token asked for by another account', async () => {
    const attacker = await phoneSignIn();
    const victim = await phoneSignIn();
    const address = email();
    assert.equal((await api.post('/api/auth/magic-link/send', { email: address, purpose: 'link' }, { token: attacker.jwt })).status, 204);
    const { token } = lastLinkTo(address);
    const res = await api.post('/api/auth/magic-link/link', { token }, { token: victim.jwt });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(errorCode(res), 'INVALID_TOKEN');
    assert.match((await stored(victim.user.id)).email, /@phone\.invalid$/);
    // Not used up by the refusal: the account that asked for it still can.
    const own = await api.post('/api/auth/magic-link/link', { token }, { token: attacker.jwt });
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.equal(own.body.user.email, address);
  });

  it('a link token does not sign in (verify refuses it)', async () => {
    const user = await phoneSignIn();
    const address = email();
    await api.post('/api/auth/magic-link/send', { email: address, purpose: 'link' }, { token: user.jwt });
    const res = await api.post('/api/auth/magic-link/verify', { token: lastLinkTo(address).token });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(errorCode(res), 'INVALID_TOKEN');
  });

  it('asking for a link token needs a signed-in user', async () => {
    const res = await api.post('/api/auth/magic-link/send', { email: email(), purpose: 'link' });
    assert.ok([401, 403].includes(res.status), JSON.stringify(res.body));
  });

  it('the email of a link is in its URL, for the landing page to ask "Add <email>?"', async () => {
    const user = await phoneSignIn();
    const address = email();
    await api.post('/api/auth/magic-link/send', { email: address, purpose: 'link', callbackURL: '/account?link=email' }, { token: user.jwt });
    const url = new URL(lastLinkTo(address).url);
    assert.equal(url.searchParams.get('email'), address);
    assert.equal(url.searchParams.get('callbackURL'), '/account?link=email');
  });

  it('replacing an already verified email needs a recent sign-in', async () => {
    const user = await magicLinkSignIn(email());
    await ageSessions(user.user.id, 60);
    const res = await api.post('/api/auth/magic-link/send', { email: email(), purpose: 'link' }, { token: user.jwt });
    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.equal(errorCode(res), 'REAUTH_REQUIRED');

    // A phone-only account adds its first real address without it.
    const phoneUser = await phoneSignIn();
    await ageSessions(phoneUser.user.id, 60);
    assert.equal((await api.post('/api/auth/magic-link/send', { email: email(), purpose: 'link' }, { token: phoneUser.jwt })).status, 204);
  });
});

describe('A2: proving the address takes over a pre-registered account cleanly', () => {
  it('magic link: the unconfirmed password sign-up loses its password and tokens', async () => {
    const address = email();
    const { user } = await preRegister(address);
    await app.strapi.db.query(USER).update({ where: { id: user.id }, data: { resetPasswordToken: 'attacker-reset' } });

    const session = await magicLinkSignIn(address);
    assert.equal(session.user.id, user.id);
    const row = await stored(user.id);
    assert.equal(row.confirmed, true);
    assert.equal(row.password, null, 'whoever chose that password never proved the address');
    assert.equal(row.confirmationToken, null);
    assert.equal(row.resetPasswordToken, null);
    assert.equal((await api.post('/api/auth/local', { identifier: address, password: PASSWORD })).status, 400);
  });

  it("magic link without email confirmation: the attacker's password and sessions are gone", async () => {
    await withoutEmailConfirmation(async () => {
      const address = email();
      const attacker = await preRegister(address);
      assert.ok(attacker.refreshToken, 'without confirmation, register signs in');

      const session = await magicLinkSignIn(address);
      assert.equal(session.user.id, attacker.user.id);
      assert.equal((await stored(attacker.user.id)).password, null);
      const refresh = await api.post('/api/auth/refresh', { refreshToken: attacker.refreshToken });
      assert.equal(refresh.status, 401, JSON.stringify(refresh.body));
      assert.equal((await api.post('/api/auth/local', { identifier: address, password: PASSWORD })).status, 400);
      // The victim's own session works.
      assert.equal((await api.get('/api/auth/me', { token: session.jwt })).status, 200);
    });
  });

  it('a trusted OAuth provider: the unconfirmed password sign-up loses its password', async () => {
    const address = email();
    const { user } = await preRegister(address);
    const res = await oauthSignIn('mock', { id: unique('g'), email: address, emailVerified: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.id, user.id);
    const row = await stored(user.id);
    assert.equal(row.confirmed, true);
    assert.equal(row.password, null);
    assert.equal((await api.post('/api/auth/local', { identifier: address, password: PASSWORD })).status, 400);
  });

  it('without email confirmation, an OAuth provider never links by email (ACCOUNT_EXISTS)', async () => {
    await withoutEmailConfirmation(async () => {
      const address = email();
      await preRegister(address);
      const res = await oauthSignIn('mock', { id: unique('g'), email: address, emailVerified: true });
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(errorCode(res), 'ACCOUNT_EXISTS');
    });
  });
});

describe('A6: usernames cannot pose as an email', () => {
  it("refuses another user's email as a username (it would shadow their sign-in)", async () => {
    const victim = await magicLinkSignIn(email());
    const attacker = await phoneSignIn();
    for (const username of [victim.user.email, victim.user.email.toUpperCase()]) {
      const res = await api.request('PUT', '/api/auth/profile', { body: { username }, token: attacker.jwt });
      assert.equal(res.status, 400, `${username}: ${JSON.stringify(res.body)}`);
    }
    // The victim still signs in with the address as identifier (password set for the check).
    await app.strapi.plugin('users-permissions').service('user').edit(victim.user.id, { password: 'victim password' });
    assert.equal((await api.post('/api/auth/local', { identifier: victim.user.email, password: 'victim password' })).status, 200);
  });

  it("refuses any '@' in a username, at sign-up too", async () => {
    const user = await phoneSignIn();
    const res = await api.request('PUT', '/api/auth/profile', { body: { username: 'someone@else' }, token: user.jwt });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    const register = await api.post('/api/auth/local/register', { username: `${unique('x')}@example.com`, email: email(), password: PASSWORD });
    assert.equal(register.status, 400, JSON.stringify(register.body));
  });
});

describe('A9: no sign-up with a reserved address', () => {
  it('refuses .invalid addresses (the phone placeholders) at /auth/local/register', async () => {
    const number = phone();
    const digits = number.replace(/\D/g, '');
    for (const address of [`${digits}@phone.invalid`, `${digits}@PHONE.INVALID`, 'someone@example.invalid']) {
      const res = await api.post('/api/auth/local/register', { username: unique('squat'), email: address, password: PASSWORD });
      assert.equal(res.status, 400, `${address}: ${JSON.stringify(res.body)}`);
    }
    // So the number still signs up.
    const session = await phoneSignIn(number);
    assert.equal(session.user.email, `${digits}@phone.invalid`);
  });
});

describe('A10: OTP guessing budget and strict bodies', () => {
  it('refuses unknown fields on the auth routes (they would split limiter keys)', async () => {
    const extra = { padding: 'x' };
    assert.equal((await api.post('/api/auth/phone/send-otp', { phoneNumber: phone(), ...extra })).status, 400);
    assert.equal((await api.post('/api/auth/phone/verify', { phoneNumber: phone(), code: '123456', ...extra })).status, 400);
    assert.equal((await api.post('/api/auth/magic-link/send', { email: email(), ...extra })).status, 400);
    assert.equal((await api.post('/api/auth/magic-link/verify', { token: 'x'.repeat(43), ...extra })).status, 400);
  });

  it('caps failed codes per number per day, across new codes', async () => {
    const limits = authConfig().rateLimit;
    const previous = limits.maxOtpFailuresPerDay;
    limits.maxOtpFailuresPerDay = 4;
    try {
      const phoneNumber = phone();
      const wrong = async () => {
        const code = await lastOtp(phoneNumber);
        return api.post('/api/auth/phone/verify', { phoneNumber, code: code === '000000' ? '111111' : '000000' });
      };
      await api.post('/api/auth/phone/send-otp', { phoneNumber });
      for (let i = 0; i < 3; i += 1) assert.equal((await wrong()).status, 400);
      // A new code does not reset the day's budget.
      await api.post('/api/auth/phone/send-otp', { phoneNumber });
      assert.equal((await wrong()).status, 400);
      const res = await api.post('/api/auth/phone/verify', { phoneNumber, code: await lastOtp(phoneNumber) });
      assert.equal(res.status, 429, JSON.stringify(res.body));
      assert.equal(errorCode(res), 'TOO_MANY_ATTEMPTS');
    } finally {
      limits.maxOtpFailuresPerDay = previous;
    }
  });

  it('successful codes do not count against the budget', async () => {
    const limits = authConfig().rateLimit;
    const previous = limits.maxOtpFailuresPerDay;
    limits.maxOtpFailuresPerDay = 1;
    try {
      const phoneNumber = phone();
      await phoneSignIn(phoneNumber);
      await phoneSignIn(phoneNumber);
    } finally {
      limits.maxOtpFailuresPerDay = previous;
    }
  });
});
