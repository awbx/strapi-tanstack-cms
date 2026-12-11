/**
 * global::request-logger (config/middlewares.ts), in place of strapi::logger:
 * one `http` line per request, `GET /path?query (12 ms) 200`, where query
 * parameters that may carry a secret or a person's address (token, secret,
 * code, email, password, key, signature...) are logged as `[redacted]`.
 * strapi::logger logged `ctx.url` as it came: newsletter and magic-link
 * tokens, webhook secrets, OAuth codes and addresses ended up in the logs.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const SENSITIVE = /token|secret|code|mail|password|passwd|key|signature|session|otp|phone/i;

/** The path and query of a request URL with sensitive parameter values replaced. */
export function redactUrl(url: string): string {
  const index = url.indexOf('?');
  if (index === -1) return url;
  const path = url.slice(0, index);
  const query = url
    .slice(index + 1)
    .split('&')
    .map((pair) => {
      const [rawName] = pair.split('=', 1);
      let name = rawName;
      try {
        name = decodeURIComponent(rawName.replace(/\+/g, ' '));
      } catch {
        // keep it raw
      }
      return SENSITIVE.test(name) ? `${rawName}=[redacted]` : pair;
    })
    .join('&');
  return `${path}?${query}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default (_config: unknown, { strapi }: { strapi: any }) =>
  async (ctx: Ctx, next: () => Promise<void>) => {
    const start = Date.now();
    try {
      await next();
    } finally {
      strapi.log.http(`${ctx.method} ${redactUrl(String(ctx.originalUrl ?? ctx.url))} (${Math.ceil(Date.now() - start)} ms) ${ctx.status}`);
    }
  };
