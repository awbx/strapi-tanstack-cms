/**
 * The site's UI strings (buttons, labels, messages): message catalogs in code,
 * one per language (`./messages`), owned by developers. Editors' copy stays in
 * Strapi (pages, menus, the cookie banner, the newsletter section).
 *
 * - Keys are typed: `t('nav.home')` only compiles for a key of the English
 *   catalog, and `{name}` placeholders must be passed (`t('x', { name })`).
 * - Plurals: a message is `{ one, other, … }` (CLDR categories), chosen with
 *   `Intl.PluralRules` from `count` (`t('search.results', { count: 3 })`).
 * - Fallbacks: the page's language (`fr`, or `fr` for `fr-CA`), then the
 *   site's default locale, then English. A Strapi locale without a catalog
 *   shows the default locale's words, never a key.
 * - Dates and numbers: `Intl` in the page's language, in UTC for dates, so
 *   the server render and the browser agree (no hydration mismatch).
 * - Validation messages of the shared zod schemas (@cms/strapi-schemas) are
 *   English sentences, also returned by Strapi: they are msgids, translated
 *   by `t.message(text)` (see ./messages/schema.ts).
 *
 * Framework-free (the React side is ./use-t.tsx): route `head()`s and loaders
 * call `getTranslator(locale, defaultLocale)` too.
 */
import { en } from './messages/en'
import { fr, frSchema } from './messages/fr'
import { matchSchemaMessage, type SchemaMessageId } from './messages/schema'

// ─── Types ─────────────────────────────────────────────────────────────────────

/** A message that depends on a number: CLDR plural categories, `other` required. */
export interface Plural {
  zero?: string
  one?: string
  two?: string
  few?: string
  many?: string
  other: string
}

export interface MessageTree {
  readonly [key: string]: string | Plural | MessageTree
}

type IsPlural<V> = V extends { readonly other: string } ? true : false

/** Every key of a catalog, dotted: `nav.home`, `search.results`. */
type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : IsPlural<T[K]> extends true ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>
}[keyof T & string]

export type English = typeof en
export type MessageKey = Leaves<English>

type At<T, K extends string> = K extends `${infer H}.${infer R}` ? (H extends keyof T ? At<T[H], R> : never) : K extends keyof T ? T[K] : never

type Placeholders<S> = S extends `${string}{${infer P}}${infer R}` ? P | Placeholders<R> : never
type ParamNames<V> = V extends string ? Placeholders<V> : IsPlural<V> extends true ? Placeholders<Exclude<V[keyof V], undefined>> | 'count' : never

type ParamsFor<K extends MessageKey> = { [P in ParamNames<At<English, K>>]: P extends 'count' ? number : string | number }
type ArgsFor<K extends MessageKey> = [ParamNames<At<English, K>>] extends [never] ? [] : [params: ParamsFor<K>]

/** A complete catalog: the English one's shape, any wording. */
export type Catalog = Widen<English>
type Widen<T> = T extends string ? string : IsPlural<T> extends true ? Plural : { -readonly [K in keyof T]: Widen<T[K]> }

/** A catalog being translated: missing keys fall back (default locale, then English). */
export type PartialCatalog = DeepPartial<Catalog>
type DeepPartial<T> = T extends string ? T : T extends Plural ? T : { [K in keyof T]?: DeepPartial<T[K]> }

/** Translations of the schemas' English validation messages (msgid → text). */
export type SchemaCatalog = Record<SchemaMessageId, string>

// ─── Catalogs ──────────────────────────────────────────────────────────────────

/**
 * The languages with UI strings. Add one: `messages/<code>.ts` typed `Catalog`
 * (or `PartialCatalog` while it is being translated) and register it here;
 * catalogs.test.ts then checks it against English.
 */
export const CATALOGS: Readonly<Record<string, PartialCatalog>> = { en, fr }
export const SCHEMA_CATALOGS: Readonly<Record<string, Partial<SchemaCatalog>>> = { fr: frSchema }

/** The catalog language for a locale code: itself (`pt-BR`), else its base language (`pt`); null when none. */
export function catalogLanguage(code: string | undefined | null): string | null {
  if (!code) return null
  if (CATALOGS[code]) return code
  const base = code.split('-')[0]!.toLowerCase()
  return CATALOGS[base] ? base : null
}

/** Where a page's strings come from, in order: its language, the site's default, English. */
export function catalogChain(locale: string, defaultLocale: string): string[] {
  const chain = [catalogLanguage(locale), catalogLanguage(defaultLocale), 'en'].filter((c): c is string => !!c)
  return [...new Set(chain)]
}

function lookup(catalog: PartialCatalog | undefined, key: string): string | Plural | undefined {
  let node: unknown = catalog
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined
    node = (node as Record<string, unknown>)[part]
  }
  if (typeof node === 'string') return node
  if (node && typeof node === 'object' && typeof (node as Plural).other === 'string') return node as Plural
  return undefined
}

// ─── Formatting ────────────────────────────────────────────────────────────────

/** The locale code as an Intl tag; English when Intl does not know it. */
export function intlLocale(code: string): string {
  try {
    return Intl.getCanonicalLocales(code)[0] ?? 'en'
  } catch {
    return 'en'
  }
}

/**
 * `{name}` placeholders replaced by `params` (numbers formatted for
 * `locale`). An unknown placeholder is left as written.
 */
export function interpolate(text: string, params: Record<string, unknown> | undefined, locale: string): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (!(name in params)) return match
    const value = params[name]
    return typeof value === 'number' ? new Intl.NumberFormat(intlLocale(locale)).format(value) : String(value)
  })
}

/** The plural form for `count` in `language` (its CLDR rules), `other` when the catalog lacks that form. */
export function selectPlural(message: Plural, count: number, language: string): string {
  const category = new Intl.PluralRules(intlLocale(language)).select(count) as keyof Plural
  if (count === 0 && message.zero !== undefined) return message.zero
  return message[category] ?? message.other
}

// Dates render on the server and hydrate in the browser: a fixed time zone,
// never the runtime's (see lib/utils/date.ts).
const TIME_ZONE = 'UTC'

// ─── Translator ────────────────────────────────────────────────────────────────

export interface Translator {
  <K extends MessageKey>(key: K, ...args: ArgsFor<K>): string
  /** The page's language (a Strapi locale code). */
  readonly locale: string
  /** The catalog language the strings come from first (`fr` for `fr-CA`, the default's when none). */
  readonly language: string
  /** A validation message from the shared schemas or Strapi (an English msgid), in the page's language. */
  message(text: string): string
  /** "Mar 15, 2026" / "15 mars 2026". */
  date(value: string | number | Date, style?: 'medium' | 'long'): string
  /** A date and time in UTC: "March 15, 2026 at 9:00 AM UTC". */
  dateTime(value: string | number | Date): string
  /** Parts of a date (`{ month: 'short' }`), UTC. */
  dateParts(value: string | number | Date, options: Intl.DateTimeFormatOptions): string
  number(value: number, options?: Intl.NumberFormatOptions): string
  /** "a, b and c" / "a, b et c". */
  list(items: readonly string[]): string
}

function createTranslator(locale: string, defaultLocale: string): Translator {
  const chain = catalogChain(locale, defaultLocale)
  const tag = intlLocale(locale)
  const translate = (key: string, params?: Record<string, unknown>): string => {
    for (const language of chain) {
      const message = lookup(CATALOGS[language], key)
      if (message === undefined) continue
      const text = typeof message === 'string' ? message : selectPlural(message, Number(params?.count ?? 0), language)
      return interpolate(text, params, locale)
    }
    // Not reachable for a typed key; an untyped one shows itself.
    return key
  }
  const schemaChain = chain.map((language) => SCHEMA_CATALOGS[language]).filter(Boolean)
  const t = translate as Translator
  return Object.assign(t, {
    locale,
    language: chain[0]!,
    message: (text: string) => {
      const known = matchSchemaMessage(text)
      if (!known) return text
      for (const catalog of schemaChain) {
        const translated = catalog![known.id]
        if (translated) return interpolate(translated, known.n === undefined ? undefined : { n: known.n }, locale)
      }
      return text
    },
    date: (value: string | number | Date, style: 'medium' | 'long' = 'medium') =>
      new Intl.DateTimeFormat(tag, { dateStyle: style, timeZone: TIME_ZONE }).format(new Date(value)),
    dateTime: (value: string | number | Date) =>
      `${new Intl.DateTimeFormat(tag, { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(value))} ${TIME_ZONE}`,
    dateParts: (value: string | number | Date, options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(tag, { timeZone: TIME_ZONE, ...options }).format(new Date(value)),
    number: (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(tag, options).format(value),
    list: (items: readonly string[]) => new Intl.ListFormat(tag, { type: 'conjunction' }).format(items),
  })
}

const translators = new Map<string, Translator>()

/** The translator for a page in `locale` (one per language pair, kept). */
export function getTranslator(locale: string, defaultLocale = 'en'): Translator {
  const id = `${locale}|${defaultLocale}`
  let translator = translators.get(id)
  if (!translator) translators.set(id, (translator = createTranslator(locale, defaultLocale)))
  return translator
}

/** A route's translator from its context (`head({ match })`, loaders): the root's locale. */
export function translatorOf(context: { locale?: string; localeConfig?: { defaultLocale: string } } | undefined): Translator {
  return getTranslator(context?.locale ?? 'en', context?.localeConfig?.defaultLocale ?? 'en')
}
