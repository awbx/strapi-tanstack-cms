/**
 * The plugin's admin texts in English and French. Keys and English texts
 * are written where they are used (`t('builder.undo', 'Undo')`); the
 * dictionaries in ../translations are registered with the admin
 * (`registerTrads`: the menu label) and read here for the admin's language
 * (Profile > Interface language, kept by the admin in localStorage).
 */
import en from '../translations/en.json';
import fr from '../translations/fr.json';

const DICTIONARIES: Record<string, Record<string, string>> = { en, fr };

export const adminLocale = (): string => {
  try {
    const stored = localStorage.getItem('strapi-admin-language');
    return stored && DICTIONARIES[stored] ? stored : 'en';
  } catch {
    return 'en';
  }
};

export type Translate = (key: string, fallback: string, values?: Record<string, string | number>) => string;

const format = (text: string, values?: Record<string, string | number>) =>
  values ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match)) : text;

export function translator(locale = adminLocale()): Translate {
  const dictionary = DICTIONARIES[locale] ?? {};
  return (key, fallback, values) => format(dictionary[key] ?? fallback, values);
}

/** `t` for the admin's language (it only changes with a page reload). */
export const useT = (): { t: Translate; locale: string } => {
  const locale = adminLocale();
  return { t: translator(locale), locale };
};

export const dictionaries = DICTIONARIES;
