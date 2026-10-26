import { sentryConfig } from '../src/utils/sentry';
import { uploadConfig } from '../src/utils/upload';

export default ({ env }: { env: any }) => {
  // Blank entries in .env (`OIDC_BUTTON_COLOR=`) must mean "unset", not "".
  const optional = (key: string): string | undefined => env(key) || undefined;

  // Both read process.env (the Secrets s3 and glitchtip on the platform).
  const upload = uploadConfig(process.env);
  return {
    ...(upload && { upload }),
    sentry: sentryConfig(process.env),
    navigation: {
      enabled: true,
      config: {
        contentTypes: [
          'api::page.page',
          'api::article.article',
          'api::event.event',
        ],
      },
    },
    'oidc-sso': {
      enabled: env.bool('OIDC_ENABLED', false),
      config: {
        issuer: env('OIDC_ISSUER'),
        endpoints: {
          authorization: env('OIDC_AUTHZ_URL'),
          token: env('OIDC_TOKEN_URL'),
          userinfo: env('OIDC_USERINFO_URL'),
          jwks: env('OIDC_JWKS_URL'),
          endSession: env('OIDC_END_SESSION_URL'),
        },
        clientId: env('OIDC_CLIENT_ID'),
        clientSecret: env('OIDC_CLIENT_SECRET'),
        // Defaults to <PUBLIC_URL>/oidc-sso/callback (http://localhost/strapi/... behind the proxy).
        redirectUri: optional('OIDC_REDIRECT_URI') ??
          `${(optional('PUBLIC_URL') ?? 'http://localhost:1337').replace(/\/+$/, '')}/oidc-sso/callback`,
        scopes: env.array('OIDC_SCOPES', ['openid', 'profile', 'email']),

        // userMapping is a function: receives verified claims, returns Strapi admin user fields.
        // Throw to reject the login. Adjust per-IdP if your provider uses non-standard claim names.
        userMapping: (claims: Record<string, any>) => {
          const fullName: string = typeof claims.name === 'string' ? claims.name.trim() : '';
          const parts = fullName.length > 0 ? fullName.split(/\s+/) : [];
          const fallbackFirst = parts[0] ?? '';
          const fallbackLast = parts.length > 1 ? parts.slice(1).join(' ') : '';
          return {
            email: claims.preferred_username ?? claims.email,
            firstName: claims.given_name ?? fallbackFirst,
            lastName: claims.family_name ?? fallbackLast,
          };
        },

        autoCreateUsers: env.bool('OIDC_AUTO_CREATE', false),
        defaultRoles: env.array('OIDC_DEFAULT_ROLES', []),
        allowedDomains: env.array('OIDC_ALLOWED_DOMAINS', []),
        useUserinfo: env.bool('OIDC_USE_USERINFO', false),
        buttonLabel: env('OIDC_BUTTON_LABEL', 'Login with SSO'),
        // URL, data URI, or inline <svg>...</svg>
        buttonIcon: optional('OIDC_BUTTON_ICON'),
        // CSS color overrides; unset values fall back to Strapi's design tokens
        buttonStyle: {
          background: optional('OIDC_BUTTON_BACKGROUND'),
          color: optional('OIDC_BUTTON_COLOR'),
          borderColor: optional('OIDC_BUTTON_BORDER_COLOR'),
          hoverBackground: optional('OIDC_BUTTON_HOVER_BACKGROUND'),
          hoverColor: optional('OIDC_BUTTON_HOVER_COLOR'),
        },
      },
    },
  };
};
