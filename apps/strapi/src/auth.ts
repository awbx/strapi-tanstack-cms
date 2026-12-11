/**
 * The project's end-user auth: which methods, providers and delivery
 * callbacks the auth-extras plugin runs with. Switched by `AUTH_FEATURES`
 * (`@cms/shared`); secrets come from env and are checked at boot.
 */
import { AUTH_FEATURES } from '@cms/shared';
import { roles, statement } from '@cms/shared/auth-access';

import { consoleSms, magicLink, phoneNumber, strapiAuth } from './plugins/auth-extras/builder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Env = any;

export const authConfig = (env: Env) => {
  const clientURL = env('CLIENT_URL', 'http://localhost:3000').replace(/\/+$/, '');

  return strapiAuth({
    clientURL,
    emailAndPassword: {
      enabled: AUTH_FEATURES.password,
      requireEmailVerification: AUTH_FEATURES.emailConfirmation,
    },
    // `<PROVIDER>_CLIENT_ID` / `<PROVIDER>_CLIENT_SECRET` per enabled provider.
    socialProviders: Object.fromEntries(
      AUTH_FEATURES.oauth.map((provider) => [
        provider,
        {
          clientId: env(`${provider.toUpperCase()}_CLIENT_ID`),
          clientSecret: env(`${provider.toUpperCase()}_CLIENT_SECRET`),
        },
      ]),
    ),
    // Verified emails from these providers link to an existing account.
    accountLinking: { trustedProviders: ['google'] },
    plugins: [
      // Default delivery: Strapi's email plugin (SMTP_* env).
      AUTH_FEATURES.magicLink && magicLink({ url: `${clientURL}/auth/magic-link` }),
      // Replace consoleSms() with the project's SMS gateway before production.
      AUTH_FEATURES.phoneOtp && phoneNumber({ sendOTP: consoleSms(), signUpOnVerify: true }),
    ],
    accessControl: AUTH_FEATURES.accessControl && { statement, roles, defaultRole: 'member' },
    // Deleting an account without a password needs a sign-in this recent (seconds).
    account: { reauthMaxAge: env.int('AUTH_REAUTH_MAX_AGE', 600) },
  });
};
