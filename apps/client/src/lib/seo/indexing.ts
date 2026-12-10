/**
 * Whether search engines may index the site, and the `robots.txt` that says so.
 *
 * Indexing is opt-in: on only when `SITE_INDEXING=true` (or `1`) and
 * `SITE_URL` is set, so staging, dev, e2e and any deploy that forgot the
 * switch answer `Disallow: /` and carry `<meta name="robots" content="noindex">`.
 * NODE_ENV cannot decide it: every image runs with NODE_ENV=production.
 *
 * Framework-free, unit-tested.
 */

type Env = Record<string, string | undefined>

/** Paths no crawler should visit: auth, account, the request workflow, the app's API (the BFF proxy, preview). */
export const PRIVATE_PATHS = ['/auth', '/account', '/requests', '/api'] as const

export function indexingEnabled(env: Env): boolean {
  const flag = env.SITE_INDEXING?.trim().toLowerCase()
  return (flag === 'true' || flag === '1') && !!env.SITE_URL?.trim()
}

/** Whether a site path (unprefixed: the private routes have no language prefix) is private. */
export function isPrivatePath(pathname: string): boolean {
  return PRIVATE_PATHS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

/**
 * `robots.txt`. Indexing on: everything but the private paths (each as
 * itself, `$`, and its subtree, so `/auth` does not also block `/authors`),
 * and the sitemap. Off: nothing.
 */
export function robotsTxt({ indexing, origin }: { indexing: boolean; origin: string }): string {
  if (!indexing) return ['# Indexing is off (SITE_INDEXING, SITE_URL): not the production site.', 'User-agent: *', 'Disallow: /', ''].join('\n')
  return [
    'User-agent: *',
    'Allow: /',
    ...PRIVATE_PATHS.flatMap((path) => [`Disallow: ${path}$`, `Disallow: ${path}/`]),
    '',
    `Sitemap: ${origin.replace(/\/+$/, '')}/sitemap.xml`,
    '',
  ].join('\n')
}
