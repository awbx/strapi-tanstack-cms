/**
 * The site's languages: the locales configured in Strapi (Settings →
 * Internationalization), read from `GET /api/i18n/locales` on the server
 * (locales.server.ts) and handed to the browser with the page.
 *
 * URLs: the default locale has no prefix (`/about`), the others do
 * (`/fr/about`). The routes live under an optional `{-$locale}` path param
 * (routes/{-$locale}/route.tsx), whose `params.parse` asks `isLocaleCode`
 * which first segments are languages: the router matches synchronously, so
 * the list it reads is this module's (`setLocaleConfig`), filled on the
 * server before the request is routed and from the dehydrated router in the
 * browser.
 *
 * Framework-free: pure functions over a `LocaleConfig`, unit-tested.
 */

export interface SiteLocale {
  /** Strapi's code: `en`, `fr`, `pt-BR`. */
  code: string
  /** Strapi's name: `French (fr)`. */
  name: string
}

export interface LocaleConfig {
  defaultLocale: string
  locales: SiteLocale[]
}

/** The language the visitor chose in the switch (not httpOnly: the browser writes it). */
export const LOCALE_COOKIE = 'cms_locale'
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

/**
 * Only while Strapi's list cannot be read (Strapi down at the first request):
 * one language, unprefixed URLs, Strapi's own default for the content.
 */
export const FALLBACK_LOCALE_CONFIG: LocaleConfig = { defaultLocale: 'en', locales: [{ code: 'en', name: 'English (en)' }] }

/** Paths that are never localized: the app's API, auth and account pages, media. */
const UNLOCALIZED_PREFIXES = ['/api', '/auth', '/account', '/uploads', '/app-config', '/_serverFn', '/metrics']

const LOCALE_CODE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/

interface StrapiLocale {
  code?: unknown
  name?: unknown
  isDefault?: unknown
}

/** Strapi's `GET /api/i18n/locales` body as a config; null when it holds no usable locale. */
export function parseStrapiLocales(body: unknown): LocaleConfig | null {
  if (!Array.isArray(body)) return null
  const locales: SiteLocale[] = []
  let defaultLocale: string | undefined
  for (const item of body as StrapiLocale[]) {
    if (!item || typeof item.code !== 'string' || !LOCALE_CODE.test(item.code)) continue
    if (locales.some((l) => l.code === item.code)) continue
    locales.push({ code: item.code, name: typeof item.name === 'string' && item.name ? item.name : item.code })
    if (item.isDefault === true) defaultLocale = item.code
  }
  if (!locales.length) return null
  defaultLocale ??= locales[0]!.code
  // The default first, then Strapi's order.
  locales.sort((a, b) => Number(b.code === defaultLocale) - Number(a.code === defaultLocale))
  return { defaultLocale, locales }
}

// ─── The router's list ─────────────────────────────────────────────────────────

let current: LocaleConfig = FALLBACK_LOCALE_CONFIG

/** The list the router matches URLs against. */
export function getLocaleConfig(): LocaleConfig {
  return current
}

export function setLocaleConfig(config: LocaleConfig | null | undefined) {
  if (config?.locales.length) current = config
}

/** Whether `code` is one of the site's languages (exact code, as Strapi spells it). */
export function isLocaleCode(code: string | undefined, config: LocaleConfig = current): code is string {
  return !!code && config.locales.some((l) => l.code === code)
}

// ─── URLs ──────────────────────────────────────────────────────────────────────

function splitHref(href: string) {
  const at = href.search(/[?#]/)
  return at === -1 ? { path: href, suffix: '' } : { path: href.slice(0, at), suffix: href.slice(at) }
}

function firstSegment(pathname: string) {
  return pathname.split('/')[1] ?? ''
}

/** Whether a site path is outside the localized pages (API, auth, account, media). */
export function isUnlocalizedPath(pathname: string) {
  return UNLOCALIZED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

export interface ResolvedLocale {
  /** The page's language: the prefix's, else the default. */
  locale: string
  /** The language prefix the URL has, if any (the default's too: `/en/about`). */
  prefix: string | null
  /** The path without it: `/fr/about` → `/about`, `/fr` → `/`. */
  path: string
}

/** The language of a URL path. */
export function resolveLocale(pathname: string, config: LocaleConfig = current): ResolvedLocale {
  const segment = firstSegment(pathname)
  if (!isLocaleCode(segment, config)) return { locale: config.defaultLocale, prefix: null, path: pathname || '/' }
  return { locale: segment, prefix: segment, path: pathname.slice(segment.length + 1) || '/' }
}

/**
 * `href` (a site path from the CMS, a menu, rich text) as a link in `locale`:
 * `/about` → `/fr/about`, `/` → `/fr`, query and hash kept. Left as is:
 * the default locale, external and relative URLs, anchors, paths that
 * already carry a language, and the unlocalized paths (/api, /auth,
 * /account, /uploads).
 */
export function localizeHref(href: string, locale: string, config: LocaleConfig = current): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href
  if (locale === config.defaultLocale || !isLocaleCode(locale, config)) return href
  const { path, suffix } = splitHref(href)
  if (isUnlocalizedPath(path) || isLocaleCode(firstSegment(path), config)) return href
  return `/${locale}${path === '/' ? '' : path}${suffix}`
}

/** The same page in another language: `/fr/articles?page=2` → `/articles?page=2` (default) or `/uk/articles?page=2`. */
export function switchLocaleHref(href: string, locale: string, config: LocaleConfig = current): string {
  const { path, suffix } = splitHref(href)
  return localizeHref(`${resolveLocale(path, config).path}${suffix}`, locale, config)
}

/** The `{-$locale}` route param for a language: none for the default. */
export function localeParam(locale: string, config: LocaleConfig = current): string | undefined {
  return locale === config.defaultLocale ? undefined : locale
}

// ─── Localized documents ───────────────────────────────────────────────────────

/** A document's versions: its own locale and slug, and those of its `localizations`. */
export interface LocalizedDocument {
  locale?: string | null
  slug?: string | null
  localizations?: ReadonlyArray<{ locale?: string | null; slug?: string | null }> | null
}

/**
 * The URL of each language version of a document (`toPath` builds the
 * unprefixed path from a slug), for the switch and the hreflang links.
 * Languages the site no longer has are left out.
 */
export function documentAlternates(
  document: LocalizedDocument,
  toPath: (slug: string) => string,
  config: LocaleConfig = current,
): Record<string, string> {
  const alternates: Record<string, string> = {}
  const versions = [document, ...(document.localizations ?? [])]
  for (const version of versions) {
    if (!version.locale || typeof version.slug !== 'string' || !isLocaleCode(version.locale, config)) continue
    alternates[version.locale] ??= localizeHref(toPath(version.slug), version.locale, config)
  }
  return alternates
}

/** Every language of a page that is the same in all of them (the lists): `/articles`, `/fr/articles`. */
export function pathAlternates(path: string, config: LocaleConfig = current): Record<string, string> {
  return Object.fromEntries(config.locales.map((l) => [l.code, localizeHref(path, l.code, config)]))
}

/**
 * Where the switch goes for `locale`: the page's version in that language
 * when it has one (`alternates`), that language's home when the page has
 * versions but none in it, else the same path in that language.
 */
export function switchTarget(
  locale: string,
  { href, alternates }: { href: string; alternates?: Record<string, string> | null },
  config: LocaleConfig = current,
): string {
  if (alternates) return alternates[locale] ?? localizeHref('/', locale, config)
  return switchLocaleHref(href, locale, config)
}

// ─── Names ─────────────────────────────────────────────────────────────────────

/**
 * A language's name in that language ("Français", "English", "Українська"),
 * for the switch and the fallback notice; Strapi's name when the runtime has
 * no name for the code.
 */
export function languageName(code: string, config: LocaleConfig = current): string {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code)
    if (name && name !== code) return name.charAt(0).toLocaleUpperCase(code) + name.slice(1)
  } catch {
    // An invalid tag for Intl: Strapi's name.
  }
  return config.locales.find((l) => l.code === code)?.name ?? code
}
