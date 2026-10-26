/**
 * @strapi/plugin-sentry, reporting to the platform's GlitchTip (Sentry-compatible).
 * The platform gives every environment SENTRY_DSN and SENTRY_ENVIRONMENT (its
 * Secret `glitchtip`); without a DSN the plugin stays off (compose, local).
 */
type Env = Record<string, string | undefined>;

export function sentryConfig(env: Env) {
  const dsn = env.SENTRY_DSN;
  return {
    enabled: Boolean(dsn),
    config: {
      dsn: dsn || null,
      sendMetadata: true,
      init: {
        environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV,
        release: env.APP_VERSION || undefined,
        serverName: env.POD_NAME || undefined,
        initialScope: { tags: { service: 'strapi', namespace: env.POD_NAMESPACE, pod: env.POD_NAME } },
      },
    },
  };
}
