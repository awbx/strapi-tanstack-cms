/**
 * @strapi/plugin-sentry, reporting to the platform's GlitchTip (Sentry-compatible).
 * The platform gives every environment SENTRY_DSN and SENTRY_ENVIRONMENT (its
 * Secret `glitchtip`); without a DSN the plugin stays off (compose, local).
 *
 * The plugin attaches the Koa request to every event (body, cookies, headers,
 * query): a failed sign-in would carry the password, an admin error the admin
 * refresh cookie. `scrubStrapiEvent` drops all of that before sending, and
 * expected 4xx errors (validation, forbidden…) are not reported at all.
 */
type Env = Record<string, string | undefined>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SentryEvent = Record<string, any>;

const SENSITIVE_HEADERS = /^(authorization|cookie|set-cookie|proxy-authorization|x-api-key|x-webhook-secret|x-revalidate-secret)$/i;
const SENSITIVE_PARAMS = /(token|secret|code|password|passwd|email|key|signature|sig)/i;
// Strapi's expected errors (4xx): reported to the caller, not to GlitchTip.
const EXPECTED_ERRORS = new Set([
  'ApplicationError',
  'ValidationError',
  'YupValidationError',
  'PaginationError',
  'NotFoundError',
  'ForbiddenError',
  'UnauthorizedError',
  'RateLimitError',
  'PayloadTooLargeError',
  'PolicyError',
  'NotImplementedError',
]);

function scrubQuery(query: unknown): unknown {
  if (typeof query !== 'string') return undefined;
  const params = new URLSearchParams(query);
  for (const key of [...params.keys()]) if (SENSITIVE_PARAMS.test(key)) params.set(key, '[Filtered]');
  return params.toString();
}

function scrubUrl(url: unknown): unknown {
  if (typeof url !== 'string') return url;
  const [path, query] = url.split('?', 2);
  return query === undefined ? path : `${path}?${scrubQuery(query)}`;
}

export function scrubStrapiEvent(event: SentryEvent, hint?: { originalException?: unknown }): SentryEvent | null {
  const original = hint?.originalException as { name?: string; status?: number } | undefined;
  if (original && (EXPECTED_ERRORS.has(original.name ?? '') || (original.status && original.status < 500))) return null;
  if (event.request) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { data, cookies, headers, query_string, url, ...request } = event.request;
    event.request = {
      ...request,
      url: scrubUrl(url),
      query_string: scrubQuery(query_string),
      headers: headers
        ? Object.fromEntries(Object.entries(headers as Record<string, string>).filter(([name]) => !SENSITIVE_HEADERS.test(name)))
        : undefined,
    };
  }
  if (event.user) event.user = event.user.id === undefined ? undefined : { id: event.user.id };
  if (Array.isArray(event.breadcrumbs)) {
    event.breadcrumbs = event.breadcrumbs.map((crumb: SentryEvent) => ({
      ...crumb,
      data: crumb.data?.url ? { ...crumb.data, url: scrubUrl(crumb.data.url) } : crumb.data,
    }));
  }
  return event;
}

export function sentryConfig(env: Env) {
  const dsn = env.SENTRY_DSN;
  return {
    enabled: Boolean(dsn),
    config: {
      dsn: dsn || null,
      // Strapi version and route as tags; the request itself is scrubbed below.
      sendMetadata: true,
      init: {
        environment: env.SENTRY_ENVIRONMENT || env.NODE_ENV,
        release: env.APP_VERSION || undefined,
        serverName: env.POD_NAME || undefined,
        sendDefaultPii: false,
        initialScope: { tags: { service: 'strapi', namespace: env.POD_NAMESPACE, pod: env.POD_NAME } },
        beforeSend: scrubStrapiEvent,
      },
    },
  };
}
