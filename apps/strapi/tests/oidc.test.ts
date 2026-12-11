/**
 * OpenID Connect sign-in (auth-extras' own flow) against the fake provider of
 * ./mock-oidc.ts: no network, local JWKS, tokens signed in the test. The
 * client's server is played by the test: it keeps the sealed transaction and
 * brings back the provider's code and state, as apps/client's relay does.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';
import { CONSUMERS_TENANT, MS_TENANT, OTHER_TENANT, startMockOidc, type TokenOverrides } from './mock-oidc.ts';

const IDENTITY = 'plugin::auth-extras.auth-identity';
const USER = 'plugin::users-permissions.user';

let app: Awaited<ReturnType<typeof startStrapi>>;
let idp: Awaited<ReturnType<typeof startMockOidc>>;
let api: ReturnType<typeof client>;
let seq = 0;
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq += 1)}`;
const email = () => `${unique('sso')}@example.com`;

type Res = Awaited<ReturnType<ReturnType<typeof client>['post']>>;
const code = (res: Res) => res.body?.error?.details?.code as string | undefined;
const reason = (res: Res) => res.body?.error?.details?.reason as string | undefined;

async function authorize(provider: string, opts: { intent?: 'signIn' | 'link'; token?: string } = {}) {
  const res = await api.post(`/api/auth/oidc/${provider}/authorize`, { intent: opts.intent ?? 'signIn' }, { token: opts.token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const url = new URL(res.body.url);
  return { url: res.body.url as string, state: url.searchParams.get('state')!, transaction: res.body.transaction as string };
}

/** Authorize, consent at the provider, callback: what the client's relay does. */
async function signIn(
  provider: string,
  claims: Record<string, unknown>,
  opts: { intent?: 'signIn' | 'link'; token?: string; callbackToken?: string; overrides?: TokenOverrides & { challenge?: string } } = {},
) {
  const start = await authorize(provider, opts);
  const providerCode = idp.approve(start.url, claims, opts.overrides);
  const body = { code: providerCode, state: start.state, transaction: start.transaction };
  const res = await api.post(`/api/auth/oidc/${provider}/callback`, body, { token: opts.callbackToken ?? opts.token });
  return { res, start, body };
}

const googleUser = (overrides: Record<string, unknown> = {}) => ({
  sub: unique('g'),
  email: email(),
  email_verified: true,
  given_name: 'Ada',
  family_name: 'Lovelace',
  ...overrides,
});
const msUser = (overrides: Record<string, unknown> = {}) => ({
  sub: unique('ms'),
  oid: crypto.randomUUID(),
  email: email(),
  xms_edov: true,
  ...overrides,
});

async function passwordAccount(address = email(), confirmed = true) {
  const user = await app.strapi.plugin('users-permissions').service('user').add({
    username: unique('pw'),
    email: address,
    password: 'correct horse battery',
    provider: 'local',
    confirmed,
    role: (await app.strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: 'authenticated' } })).id,
  });
  return user as { id: number; email: string };
}

const login = async (address: string, password = 'correct horse battery') => {
  const res = await api.post('/api/auth/local', { identifier: address, password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.jwt as string;
};

before(async () => {
  idp = await startMockOidc();
  app = await startStrapi({ env: { MOCK_OIDC_URL: idp.url } });
  api = client(app.url);
});

after(async () => {
  await app?.stop();
  await idp?.close();
});

describe('authorization request', () => {
  it('asks for a code with PKCE (S256), state, nonce and the client relay as redirect_uri', async () => {
    const { url, transaction } = await authorize('google');
    const params = new URL(url).searchParams;
    assert.equal(new URL(url).origin, idp.url);
    assert.equal(params.get('response_type'), 'code');
    assert.equal(params.get('client_id'), 'google-client');
    assert.equal(params.get('redirect_uri'), 'http://client.test/api/oauth/google/callback');
    assert.equal(params.get('code_challenge_method'), 'S256');
    assert.match(params.get('code_challenge')!, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(params.get('state')!.length >= 43 && params.get('nonce')!.length >= 43);
    assert.notEqual(params.get('state'), params.get('nonce'));
    assert.equal(params.get('scope'), 'openid email profile');
    // Sealed: neither the verifier nor the nonce can be read from it.
    assert.ok(!transaction.includes(params.get('nonce')!));
    assert.ok(!Buffer.from(transaction, 'base64url').toString('latin1').includes(params.get('nonce')!));
  });

  it('refuses an unknown provider and a link without a session', async () => {
    assert.equal((await api.post('/api/auth/oidc/nope/authorize', { intent: 'signIn' })).status, 404);
    assert.equal((await api.post('/api/auth/oidc/google/authorize', { intent: 'link' })).status, 401);
    assert.equal((await api.post('/api/auth/oidc/google/authorize', { intent: 'signIn', extra: 1 })).status, 400);
  });
});

describe('sign-in and sign-up', () => {
  it('creates an account for a new verified email, then signs the same identity back in', async () => {
    const claims = googleUser();
    const first = await signIn('google', claims);
    assert.equal(first.res.status, 200, JSON.stringify(first.res.body));
    assert.equal(first.res.body.intent, 'signIn');
    assert.equal(first.res.body.created, true);
    assert.equal(first.res.body.user.email, claims.email);
    assert.ok(first.res.body.jwt && first.res.body.refreshToken);

    // The provider's names prefill the profile; the rest is the complete-profile flow's.
    const me = await api.get('/api/auth/me', { token: first.res.body.jwt });
    assert.equal(me.body.user.firstName, 'Ada');
    assert.equal(me.body.user.lastName, 'Lovelace');
    assert.equal(me.body.user.profileCompletedAt, null);
    assert.equal(me.body.user.role.type, 'member', 'access control: the default role, as for any new user');

    const again = await signIn('google', { ...claims, email: email() });
    assert.equal(again.res.status, 200);
    assert.equal(again.res.body.created, false);
    assert.equal(again.res.body.user.id, first.res.body.user.id, 'the identity, not the email, finds the user');
  });

  it('refuses an email the provider does not vouch for: no account created', async () => {
    const claims = googleUser({ email_verified: false });
    const { res } = await signIn('google', claims);
    assert.equal(res.status, 400);
    assert.equal(code(res), 'EMAIL_NOT_VERIFIED');
    assert.equal(await app.strapi.db.query(USER).count({ where: { email: claims.email } }), 0);

    const noEmail = await signIn('google', googleUser({ email: undefined }));
    assert.equal(code(noEmail.res), 'EMAIL_NOT_VERIFIED');
  });

  it('links a verified email to the existing account (trusted provider)', async () => {
    const account = await passwordAccount();
    const { res } = await signIn('google', googleUser({ email: account.email.toUpperCase() }));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.id, account.id);
    assert.equal(res.body.created, false);
    // The password still works: linking adds a way in.
    await login(account.email);
  });

  it('an unconfirmed password sign-up loses its password when the owner of the email signs in (pre-account takeover)', async () => {
    const account = await passwordAccount(email(), false);
    const { res } = await signIn('google', googleUser({ email: account.email }));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.id, account.id);
    const stored = await app.strapi.db.query(USER).findOne({ where: { id: account.id } });
    assert.equal(stored.confirmed, true);
    assert.equal(stored.password, null, 'whoever chose that password never proved the address');
    assert.equal((await api.post('/api/auth/local', { identifier: account.email, password: 'correct horse battery' })).status, 400);
  });

  it('pre-account takeover: the unconfirmed sign-up also loses its reset token', async () => {
    const account = await passwordAccount(email(), false);
    await app.strapi.db.query(USER).update({ where: { id: account.id }, data: { resetPasswordToken: 'attacker-reset' } });
    const { res } = await signIn('google', googleUser({ email: account.email }));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const stored = await app.strapi.db.query(USER).findOne({ where: { id: account.id } });
    assert.equal(stored.resetPasswordToken, null);
    assert.equal(stored.confirmationToken, null);
  });

  it('without email confirmation, a provider never links by email (the address was never proven)', async () => {
    const config = app.strapi.config.get('plugin::auth-extras');
    config.emailAndPassword.requireEmailVerification = false;
    try {
      const account = await passwordAccount();
      const { res } = await signIn('google', googleUser({ email: account.email }));
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(code(res), 'ACCOUNT_EXISTS');
    } finally {
      config.emailAndPassword.requireEmailVerification = true;
    }
  });

  it('GOOGLE_HOSTED_DOMAIN: only ID tokens of that Workspace domain (hd claim) sign in', async () => {
    const google = app.strapi.config.get('plugin::auth-extras').oidcProviders.google;
    google.hostedDomain = 'acme.example';
    try {
      for (const claims of [googleUser(), googleUser({ hd: 'other.example' })]) {
        const { res } = await signIn('google', claims);
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.equal(code(res), 'OAUTH_FAILED');
        assert.equal(reason(res), 'wrong_domain');
      }
      const { res } = await signIn('google', googleUser({ hd: 'ACME.example' }));
      assert.equal(res.status, 200, JSON.stringify(res.body));
    } finally {
      delete google.hostedDomain;
    }
  });

  it('an untrusted provider does not link by email: sign in first, then link', async () => {
    const account = await passwordAccount();
    const { res } = await signIn('oidc', { sub: unique('o'), email: account.email, email_verified: true });
    assert.equal(res.status, 400);
    assert.equal(code(res), 'ACCOUNT_EXISTS');
  });

  it('a blocked account gets no session', async () => {
    const claims = googleUser();
    const first = await signIn('google', claims);
    await app.strapi.db.query(USER).update({ where: { id: first.res.body.user.id }, data: { blocked: true } });
    const again = await signIn('google', claims);
    assert.equal(again.res.status, 403);
    assert.equal(code(again.res), 'BLOCKED');
  });

  it('the generic provider works from its issuer alone (discovery, client_secret_basic)', async () => {
    const { res } = await signIn('oidc', { sub: unique('o'), email: email(), email_verified: true, preferred_username: 'grace' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.created, true);
    assert.match(res.body.user.username, /^grace/);
  });
});

describe('Microsoft Entra ID', () => {
  it('single tenant: signs in an account of the tenant with a verified email domain (xms_edov)', async () => {
    const claims = msUser();
    const { res } = await signIn('microsoft', claims);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const identity = await app.strapi.db.query(IDENTITY).findOne({ where: { user: res.body.user.id, provider: 'microsoft' } });
    assert.equal(identity.providerUserId, `${MS_TENANT}:${claims.oid}`, 'tid:oid, the same for every app registration');
  });

  it('the email is not verified without xms_edov (a tenant admin can set any mail address)', async () => {
    const { res } = await signIn('microsoft', msUser({ xms_edov: undefined }));
    assert.equal(code(res), 'EMAIL_NOT_VERIFIED');
  });

  it('single tenant: refuses another tenant, even with a matching issuer', async () => {
    const { res } = await signIn('microsoft', msUser({ tid: OTHER_TENANT }));
    assert.equal(res.status, 400);
    assert.equal(code(res), 'OAUTH_FAILED');
    assert.equal(reason(res), 'wrong_tenant');
  });

  it('organizations: any work tenant (issuer carries its tid), never personal accounts', async () => {
    const ok = await signIn('msorgs', msUser({ tid: OTHER_TENANT }));
    assert.equal(ok.res.status, 200, JSON.stringify(ok.res.body));

    const personal = await signIn('msorgs', msUser({ tid: CONSUMERS_TENANT }));
    assert.equal(reason(personal.res), 'wrong_tenant');

    // The issuer must name the token's own tenant.
    const mixed = await signIn('msorgs', msUser({ tid: OTHER_TENANT, iss: idp.issuers()['ms-orgs'].replace('{tenantid}', MS_TENANT) }));
    assert.equal(reason(mixed.res), 'wrong_issuer');
  });
});

describe('protocol checks', () => {
  const refused = async (res: Res, why: string) => {
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(code(res), 'OAUTH_FAILED');
    assert.equal(reason(res), why);
  };

  it('state mismatch: an answer to another sign-in (login CSRF)', async () => {
    const mine = await authorize('google');
    const theirs = await authorize('google');
    const providerCode = idp.approve(theirs.url, googleUser());
    const res = await api.post('/api/auth/oidc/google/callback', { code: providerCode, state: theirs.state, transaction: mine.transaction });
    await refused(res, 'state_mismatch');
  });

  it('a tampered, foreign or other-provider transaction does not open', async () => {
    const start = await authorize('google');
    const providerCode = idp.approve(start.url, googleUser());
    const flipped = Buffer.from(start.transaction, 'base64url');
    flipped[flipped.length - 1] ^= 1;
    await refused(
      await api.post('/api/auth/oidc/google/callback', { code: providerCode, state: start.state, transaction: flipped.toString('base64url') }),
      'bad_transaction',
    );
    await refused(
      await api.post('/api/auth/oidc/oidc/callback', { code: providerCode, state: start.state, transaction: start.transaction }),
      'bad_transaction',
    );
  });

  it('a replayed answer (same code, state and transaction) is refused', async () => {
    const { res, body } = await signIn('google', googleUser());
    assert.equal(res.status, 200);
    await refused(await api.post('/api/auth/oidc/google/callback', body), 'state_used');
  });

  it("a code replayed into another sign-in fails at the provider (PKCE and single use)", async () => {
    const first = await signIn('google', googleUser());
    assert.equal(first.res.status, 200);
    const second = await authorize('google');
    await refused(
      await api.post('/api/auth/oidc/google/callback', { code: first.body.code, state: second.state, transaction: second.transaction }),
      'token_exchange',
    );
  });

  it('PKCE: a code issued for another challenge is not exchanged', async () => {
    const { res } = await signIn('google', googleUser(), { overrides: { challenge: 'A'.repeat(43) } });
    await refused(res, 'token_exchange');
  });

  it('nonce mismatch', async () => {
    await refused((await signIn('google', googleUser({ nonce: 'not-the-nonce' }))).res, 'nonce_mismatch');
  });

  it('wrong audience, issuer, authorized party; expired or future tokens', async () => {
    await refused((await signIn('google', googleUser({ aud: 'someone-else' }))).res, 'wrong_audience');
    await refused((await signIn('google', googleUser({ aud: ['google-client', 'other'], azp: 'other' }))).res, 'wrong_audience');
    await refused((await signIn('google', googleUser({ iss: 'https://evil.example' }))).res, 'wrong_issuer');
    const now = Math.floor(Date.now() / 1000);
    await refused((await signIn('google', googleUser({ exp: now - 120 }))).res, 'expired');
    await refused((await signIn('google', googleUser({ iat: now - 3600, exp: now + 300 }))).res, 'expired');
    await refused((await signIn('google', googleUser({ iat: now + 600 }))).res, 'not_yet_valid');
  });

  it('signatures: a foreign key, an unknown kid, HMAC and `none` are refused', async () => {
    await refused((await signIn('google', googleUser(), { overrides: { foreignKey: true } })).res, 'bad_signature');
    await refused((await signIn('google', googleUser(), { overrides: { foreignKey: true, header: { kid: 'k2' } } })).res, 'unknown_key');
    await refused((await signIn('google', googleUser(), { overrides: { hmac: true, header: { alg: 'HS256' } } })).res, 'unsupported_alg');
    await refused((await signIn('google', googleUser(), { overrides: { header: { alg: 'none' } } })).res, 'unsupported_alg');
  });

  it('keys are cached: the JWKS is not fetched for every sign-in', async () => {
    const before = idp.stats.jwksFetches;
    for (let i = 0; i < 3; i += 1) assert.equal((await signIn('google', googleUser())).res.status, 200);
    assert.equal(idp.stats.jwksFetches, before);
  });
});

describe('linking and unlinking', () => {
  it('a signed-in user links a provider, whatever its email; it lists, then unlinks', async () => {
    const account = await passwordAccount();
    const token = await login(account.email);
    const { res } = await signIn('microsoft', msUser({ email: 'someone-else@example.org', xms_edov: undefined }), { intent: 'link', token });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.intent, 'link');
    assert.equal(res.body.jwt, undefined, 'linking keeps the current session');
    assert.equal(res.body.user.id, account.id);

    const list = await api.get('/api/auth/identities', { token });
    const linked = list.body.data.find((identity: { provider: string }) => identity.provider === 'microsoft');
    assert.ok(linked);
    assert.equal(linked.verifiedAt, null);

    const removed = await api.request('DELETE', `/api/auth/identities/${linked.documentId}`, { token });
    assert.equal(removed.status, 204);
    const after = await api.get('/api/auth/identities', { token });
    assert.ok(!after.body.data.some((identity: { provider: string }) => identity.provider === 'microsoft'));
  });

  it('a link completed by another signed-in user is refused (the transaction names who started it)', async () => {
    const alice = await login((await passwordAccount()).email);
    const mallory = await login((await passwordAccount()).email);
    const { res } = await signIn('google', googleUser(), { intent: 'link', token: alice, callbackToken: mallory });
    assert.equal(code(res), 'OAUTH_FAILED');
    assert.equal(reason(res), 'link_user_mismatch');

    const anonymous = await signIn('google', googleUser(), { intent: 'link', token: alice, callbackToken: '' });
    assert.equal(reason(anonymous.res), 'link_user_mismatch');
  });

  it('an identity that belongs to another account cannot be linked', async () => {
    const claims = googleUser();
    assert.equal((await signIn('google', claims)).res.status, 200);
    const other = await login((await passwordAccount()).email);
    const { res } = await signIn('google', claims, { intent: 'link', token: other });
    assert.equal(code(res), 'ALREADY_LINKED');
  });

  it("cannot remove the last sign-in method, nor another user's", async () => {
    const config = app.strapi.config.get('plugin::auth-extras');
    const magicLink = config.magicLink;
    // Magic link on: any real address can always sign in. Off, the provider is the only way in.
    app.strapi.config.set('plugin::auth-extras.magicLink', undefined);
    try {
      const { res } = await signIn('google', googleUser());
      const token = res.body.jwt;
      const [identity] = (await api.get('/api/auth/identities', { token })).body.data;
      const last = await api.request('DELETE', `/api/auth/identities/${identity.documentId}`, { token });
      assert.equal(last.status, 400);
      assert.equal(code(last), 'LAST_SIGN_IN_METHOD');

      const stranger = await login((await passwordAccount()).email);
      assert.equal((await api.request('DELETE', `/api/auth/identities/${identity.documentId}`, { token: stranger })).status, 404);
      assert.ok([401, 403].includes((await api.request('DELETE', `/api/auth/identities/${identity.documentId}`)).status));

      // A second provider makes the first one removable.
      assert.equal((await signIn('microsoft', msUser(), { intent: 'link', token })).res.status, 200);
      assert.equal((await api.request('DELETE', `/api/auth/identities/${identity.documentId}`, { token })).status, 204);
    } finally {
      app.strapi.config.set('plugin::auth-extras.magicLink', magicLink);
    }
  });
});

describe('personal data', () => {
  it('the export lists provider identities; erasure deletes them', async () => {
    const { res } = await signIn('google', googleUser());
    const token = res.body.jwt;
    const exported = await api.get('/api/auth/me/export', { token });
    assert.equal(exported.status, 200);
    const identities = exported.body.data.account.identities;
    assert.ok(identities.some((identity: { provider: string }) => identity.provider === 'google'));

    // Just signed in: recent enough to delete without a password.
    const deleted = await api.request('DELETE', '/api/auth/me', { token });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.equal(await app.strapi.db.query(IDENTITY).count({ where: { user: res.body.user.id } }), 0);
  });
});

describe('boot checks', () => {
  const register = () => app.requireDist('src/plugins/auth-extras/server/register.js');
  const builder = () => app.requireDist('src/plugins/auth-extras/builder.js');
  const fakeStrapi = () => ({
    config: {
      get: (key: string, fallback?: unknown) =>
        (({ 'plugin::users-permissions.jwtManagement': 'refresh', 'plugin::users-permissions.jwtSecret': 's' }) as Record<string, unknown>)[key] ?? fallback,
    },
    plugin: () => ({ service: () => ({ get: () => undefined }) }),
    log: { warn() {} },
  });
  const inProduction = (fn: () => void) => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      fn();
    } finally {
      process.env.NODE_ENV = env;
    }
  };

  it('production: an enabled provider without its secret stops the boot, with the variable to set', () => {
    const { assertConfig } = register();
    const { strapiAuth } = builder();
    inProduction(() => {
      assert.doesNotThrow(() => assertConfig(strapiAuth({ clientURL: 'https://site.example' }), fakeStrapi()), 'no provider: nothing to check');
      assert.throws(
        () => assertConfig(strapiAuth({ clientURL: 'https://site.example', oidcProviders: { microsoft: { clientId: 'id' } } }), fakeStrapi()),
        /MICROSOFT_CLIENT_SECRET/,
      );
      assert.throws(
        () => assertConfig(strapiAuth({ clientURL: 'https://site.example', oidcProviders: { oidc: { clientId: 'id', clientSecret: 's' } } }), fakeStrapi()),
        /issuer is not set/,
      );
      assert.throws(
        () => assertConfig(strapiAuth({ clientURL: 'x', oidcProviders: { microsoft: { clientId: 'i', clientSecret: 's', tenant: 'not a tenant' } } }), fakeStrapi()),
        /tenant/,
      );
    });
    // Development: a warning, not a failure.
    assert.doesNotThrow(() => assertConfig(strapiAuth({ clientURL: 'http://x', oidcProviders: { google: {} } }), fakeStrapi()));
  });
});

describe('rate limit', () => {
  it('starting sign-ins is limited per IP', async () => {
    let limited: Res | undefined;
    for (let i = 0; i < 80 && !limited; i += 1) {
      const res = await api.post('/api/auth/oidc/google/authorize', { intent: 'signIn' });
      if (res.status === 429) limited = res;
      else assert.equal(res.status, 200);
    }
    assert.ok(limited, 'no 429 after 80 starts');
    assert.equal(code(limited), 'RATE_LIMITED');
  });
});
