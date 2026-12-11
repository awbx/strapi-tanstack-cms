/**
 * The origins strapi::cors answers (config/middlewares.ts): CORS_ORIGINS
 * (comma-separated), plus the site (CLIENT_URL, PREVIEW_CLIENT_URL) and
 * Strapi's own public URL (PUBLIC_URL). Any other origin gets no CORS
 * headers, so no other site can read answers with the visitor's cookies.
 * Strapi's default (`*`, credentials on) echoed every origin.
 */
type Env = Record<string, string | undefined>;

const originOf = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
};

export function corsOrigins(env: Env): string[] {
  const listed = (env.CORS_ORIGINS ?? '').split(',').filter((entry) => entry.trim() !== '');
  const candidates = [...listed, env.CLIENT_URL, env.PREVIEW_CLIENT_URL, env.PUBLIC_URL].filter((value): value is string => Boolean(value));
  const origins = candidates.map(originOf);
  const invalid = listed.filter((entry) => !originOf(entry));
  if (invalid.length) throw new Error(`CORS_ORIGINS has entries that are not http(s) origins: ${invalid.join(', ')}`);
  return [...new Set(origins.filter((origin): origin is string => origin !== null))];
}
