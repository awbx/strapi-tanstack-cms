/**
 * Integration tests (tests/, NODE_ENV=test): auth-extras with every method on,
 * an in-memory mailer, the console SMS adapter, mock OAuth providers (the
 * test's own server, MOCK_OAUTH_URL) and test statements/roles. Merged over
 * config/plugins.ts.
 */
import {
  consoleSms,
  magicLink,
  phoneNumber,
  strapiAuth,
  type SendMagicLink,
  type SocialProviderProfile,
} from '../../../src/plugins/auth-extras/builder';

const mockOAuth = process.env.MOCK_OAUTH_URL ?? 'http://127.0.0.1:9';

/** Keeps sent links for the tests (`sendMagicLink.sent`). */
const memoryMailer = (): SendMagicLink & { sent: Array<{ email: string; url: string; token: string }> } => {
  const sent: Array<{ email: string; url: string; token: string }> = [];
  const send = Object.assign(
    async (data: { email: string; url: string; token: string }) => {
      sent.push(data);
    },
    { sent },
  );
  return send;
};

const mockProvider = {
  clientId: 'mock-client',
  clientSecret: 'mock-secret',
  authorizeURL: `${mockOAuth}/authorize`,
  tokenURL: `${mockOAuth}/token`,
  async getUserInfo({ accessToken }: { accessToken: string }): Promise<SocialProviderProfile> {
    const response = await fetch(`${mockOAuth}/userinfo`, { headers: { authorization: `Bearer ${accessToken}` } });
    if (!response.ok) throw new Error(`userinfo ${response.status}`);
    return (await response.json()) as SocialProviderProfile;
  },
};

export default () => ({
  'users-permissions': {
    config: {
      // Per-IP limiter off: the tests exercise auth-extras' own limits.
      ratelimit: { enabled: false },
    },
  },
  'auth-extras': {
    enabled: true,
    config: strapiAuth({
      clientURL: 'http://client.test',
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      socialProviders: { mock: mockProvider, untrusted: mockProvider },
      accountLinking: { trustedProviders: ['mock'] },
      plugins: [
        magicLink({ url: 'http://client.test/auth/magic-link', sendMagicLink: memoryMailer() }),
        phoneNumber({ sendOTP: consoleSms(), signUpOnVerify: true }),
      ],
      accessControl: {
        statement: { identity: ['read:own', 'read:any'] },
        roles: {
          member: { identity: ['read:own'] },
          reviewer: { identity: ['read:any'] },
        },
        defaultRole: 'member',
      },
      rateLimit: { window: 60, maxPerIdentifier: 3, maxPerIp: 50 },
    }),
  },
  // Site search only in its own tests (tests/search.test.ts, against a real
  // Meilisearch); the others, and `pnpm cms-types`, boot without it.
  meilisearch: { enabled: process.env.SEARCH_TESTS === '1' },
  // The form builder, whatever its switch: its tests run and `pnpm cms-types`
  // documents its public routes.
  forms: { enabled: true },
  // workflow-example:begin
  // The example workflow, whatever its switch: its tests run, and `pnpm
  // cms-types` (which boots with NODE_ENV=test) always documents its routes.
  // Fast SSE fallback poll for the cross-replica test.
  'workflow-example': {
    enabled: true,
    config: { pollInterval: 200, heartbeatInterval: 25000, seed: true },
  },
  // workflow-example:end
});
