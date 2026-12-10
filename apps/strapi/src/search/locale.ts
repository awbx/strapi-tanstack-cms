/**
 * The site's default locale (Strapi i18n), whose URLs have no prefix. Read
 * at most every 30 seconds: the plugin asks once per entry it indexes.
 */
const TTL_MS = 30_000;

let cached: { value: string; at: number } | null = null;

export async function defaultLocale(): Promise<string> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  let value = 'en';
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const locales = (globalThis as any).strapi?.plugin('i18n')?.service('locales');
    value = (await locales?.getDefaultLocale?.()) || 'en';
  } catch {
    // i18n not ready: Strapi's own default.
  }
  cached = { value, at: Date.now() };
  return value;
}

/** Forget the cached value (tests, a changed default locale). */
export function resetDefaultLocale() {
  cached = null;
}
