/**
 * The site's languages: the Strapi locales the seed creates
 * (apps/strapi/data/locales.json, read by apps/strapi/src/bootstrap.ts).
 * The client lists no languages: it reads Strapi's at run time.
 */

/** Locales offered, with Strapi's names (its ISO list: "French (fr)"). */
export const LOCALES = {
  en: 'English',
  fr: 'French',
  ar: 'Arabic',
  es: 'Spanish',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
} as const;
export type LocaleCode = keyof typeof LOCALES;
export const LOCALE_CODES = Object.keys(LOCALES) as LocaleCode[];

/** Languages with demo content in apps/strapi/data and with UI string catalogs in the client. */
export const SEEDED_LOCALES: LocaleCode[] = ['en', 'fr'];
export const UI_CATALOGS: LocaleCode[] = ['en', 'fr'];

export interface LocaleChoice {
  defaultLocale: LocaleCode;
  /** Every locale, the default first. */
  locales: LocaleCode[];
}

export const isLocaleCode = (code: string): code is LocaleCode => Object.hasOwn(LOCALES, code);

/** The choice from a default and a list (the default is added when missing, duplicates go). */
export function resolveLocales(defaultLocale: string, locales: string[]): LocaleChoice {
  for (const code of [defaultLocale, ...locales]) {
    if (!isLocaleCode(code)) throw new Error(`Unknown locale "${code}" (use ${LOCALE_CODES.join(', ')}).`);
  }
  const all = [...new Set([defaultLocale, ...locales])] as LocaleCode[];
  return { defaultLocale: defaultLocale as LocaleCode, locales: all };
}

/** The contents of apps/strapi/data/locales.json. */
export function localesConfig({ defaultLocale, locales }: LocaleChoice) {
  return {
    defaultLocale,
    locales: locales.map((code) => ({ code, name: `${LOCALES[code]} (${code})` })),
  };
}

/** What the user should know about the languages chosen. */
export function localeNotes({ defaultLocale, locales }: LocaleChoice): string[] {
  const notes: string[] = [];
  const base = locales.includes('en') ? 'en' : defaultLocale;
  if (base !== 'en') {
    notes.push(`The demo content is written in English: without "en" it is seeded as the ${LOCALES[base]} version, for you to replace.`);
  }
  const unseeded = locales.filter((code) => !SEEDED_LOCALES.includes(code) && code !== base);
  if (unseeded.length) {
    notes.push(
      `${unseeded.map((code) => LOCALES[code]).join(', ')}: no demo content. Pages, menus and settings show the ${LOCALES[defaultLocale]} version with a "not available in this language yet" notice until editors translate them.`,
    );
  }
  const noCatalog = locales.filter((code) => !UI_CATALOGS.includes(code));
  if (noCatalog.length) {
    notes.push(
      `${noCatalog.map((code) => LOCALES[code]).join(', ')}: the site's own interface words (buttons, labels) fall back to ${UI_CATALOGS.includes(defaultLocale) ? LOCALES[defaultLocale] : 'English'}; add a catalog in apps/client/src/lib/i18n/messages (docs/guide.md, "UI strings").`,
    );
  }
  if (locales.includes('ar')) notes.push('Arabic: the site is laid out left to right; right-to-left layout is not built in.');
  return notes;
}
