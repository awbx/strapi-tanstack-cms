/**
 * Translated texts (SPEC.md §3): a text is a string (the same in every
 * locale) or `{ <locale>: string }`. Missing locales fall back to the
 * definition's default locale, then to any locale present.
 *
 * Texts live at fixed places only (`TEXT_KEYS`), so data that happens to
 * look like a translation (a filter `{ "tag": "x" }`) is never touched.
 */
import type { FormDefinition, Translatable } from './types.ts';

const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Whether a value is a locale code (`en`, `fr`, `pt-BR`). */
export const isLocaleCode = (value: unknown): value is string => typeof value === 'string' && LOCALE.test(value);

/** `{ en: "…", fr: "…" }`: a non-empty object whose keys are all locale codes and values all strings. */
export function isTranslationMap(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([key, text]) => LOCALE.test(key) && typeof text === 'string');
}

export const isTranslatable = (value: unknown): value is Translatable => typeof value === 'string' || isTranslationMap(value);

/**
 * The text in `locale`: that locale, else its language (`pt` for `pt-BR`),
 * else the default locale, else the first one present. Empty strings count
 * as missing.
 */
export function translate(text: Translatable | undefined | null, locale: string, defaultLocale: string): string {
  if (text === undefined || text === null) return '';
  if (typeof text === 'string') return text;
  const own = (key: string) => (Object.prototype.hasOwnProperty.call(text, key) && text[key] !== '' ? text[key] : undefined);
  const language = locale.split('-')[0];
  return own(locale) ?? own(language) ?? own(defaultLocale) ?? Object.values(text).find((value) => value !== '') ?? '';
}

/** The locale a form is served in: the one asked for when the form has it (or its language), else the default. */
export function pickLocale(definition: Pick<FormDefinition, 'locales' | 'defaultLocale'>, requested: string | undefined | null): string {
  if (requested) {
    if (definition.locales.includes(requested)) return requested;
    const language = requested.split('-')[0];
    if (definition.locales.includes(language)) return language;
  }
  return definition.defaultLocale;
}

/** Sets one locale of a text, keeping the others. A plain string becomes a map with that string in the default locale. */
export function setTranslation(text: Translatable | undefined, locale: string, value: string, defaultLocale: string): Translatable {
  const map: Record<string, string> = typeof text === 'string' ? (text === '' ? {} : { [defaultLocale]: text }) : { ...(text ?? {}) };
  if (value === '') delete map[locale];
  else map[locale] = value;
  return map;
}

/** Keys of `x-cms` objects (schema and UI) whose values are texts. */
export const X_TEXT_KEYS = new Set([
  'otherLabel',
  'alt',
  'minLabel',
  'maxLabel',
  'yesLabel',
  'noLabel',
  'addLabel',
  'removeLabel',
  'placeholder',
  'help',
]);

/** Keys of `settings` that are texts. */
export const SETTINGS_TEXT_KEYS = ['submitLabel', 'nextLabel', 'previousLabel'] as const;

export type TextPath = Array<string | number>;
export type TextVisitor = (path: TextPath, text: Translatable, set: (next: unknown) => void) => void;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function walkExtension(ext: Record<string, unknown>, path: TextPath, visit: TextVisitor) {
  for (const [key, value] of Object.entries(ext)) {
    if (X_TEXT_KEYS.has(key) && isTranslatable(value)) visit([...path, key], value, (next) => (ext[key] = next));
    else if (key === 'messages' && isObject(value)) {
      for (const [keyword, message] of Object.entries(value)) {
        if (isTranslatable(message)) visit([...path, key, keyword], message, (next) => (value[keyword] = next));
      }
    } else if (key === 'link' && isObject(value) && isTranslatable(value.label)) {
      visit([...path, key, 'label'], value.label, (next) => (value.label = next));
    }
  }
}

const SCHEMA_MAPS = ['properties', '$defs'] as const;
const SCHEMA_LISTS = ['oneOf', 'anyOf', 'allOf'] as const;
const SCHEMA_SINGLES = ['items', 'not', 'additionalProperties'] as const;

/** Every text of a JSON Schema (titles, descriptions, `x-cms` texts), depth first. */
export function walkSchemaTexts(schema: unknown, path: TextPath, visit: TextVisitor) {
  if (!isObject(schema)) return;
  for (const key of ['title', 'description'] as const) {
    if (isTranslatable(schema[key])) visit([...path, key], schema[key] as Translatable, (next) => (schema[key] = next));
  }
  if (isObject(schema['x-cms'])) walkExtension(schema['x-cms'], [...path, 'x-cms'], visit);
  for (const key of SCHEMA_MAPS) {
    const map = schema[key];
    if (isObject(map)) for (const [name, child] of Object.entries(map)) walkSchemaTexts(child, [...path, key, name], visit);
  }
  for (const key of SCHEMA_LISTS) {
    const list = schema[key];
    if (Array.isArray(list)) list.forEach((child, index) => walkSchemaTexts(child, [...path, key, index], visit));
  }
  for (const key of SCHEMA_SINGLES) walkSchemaTexts(schema[key], [...path, key], visit);
}

/** Every text of a UI schema (labels, Label texts, `x-cms` texts, repeater details). */
export function walkUiTexts(element: unknown, path: TextPath, visit: TextVisitor) {
  if (!isObject(element)) return;
  // A JSON Forms label may also be a boolean or `{ text, show }`: only texts are visited.
  if (isTranslatable(element.label)) visit([...path, 'label'], element.label, (next) => (element.label = next));
  else if (isObject(element.label) && isTranslatable(element.label.text)) {
    const label = element.label;
    visit([...path, 'label', 'text'], label.text as Translatable, (next) => (label.text = next));
  }
  if (isTranslatable(element.text)) visit([...path, 'text'], element.text, (next) => (element.text = next));
  if (isObject(element['x-cms'])) walkExtension(element['x-cms'], [...path, 'x-cms'], visit);
  if (Array.isArray(element.elements)) element.elements.forEach((child, index) => walkUiTexts(child, [...path, 'elements', index], visit));
  if (isObject(element.options) && isObject(element.options.detail)) walkUiTexts(element.options.detail, [...path, 'options', 'detail'], visit);
}

/** Every text of a definition: schema, UI schema and settings. Paths start with `schema`, `uischema` or `settings`. */
export function walkTexts(definition: FormDefinition, visit: TextVisitor) {
  walkSchemaTexts(definition.schema, ['schema'], visit);
  walkUiTexts(definition.uischema, ['uischema'], visit);
  const settings = definition.settings as Record<string, unknown> | undefined;
  if (settings) {
    for (const key of SETTINGS_TEXT_KEYS) {
      if (isTranslatable(settings[key])) visit(['settings', key], settings[key] as Translatable, (next) => (settings[key] = next));
    }
  }
}

export interface MissingTranslation {
  /** Where the text is, e.g. `["schema", "properties", "email", "title"]`. */
  path: TextPath;
  /** Locales of the form without this text. */
  locales: string[];
}

/**
 * Texts that are not written in every locale of the form (the builder's
 * language switcher flags them). A plain string counts as written in the
 * default locale only. Empty texts are ignored.
 */
export function missingTranslations(definition: FormDefinition): MissingTranslation[] {
  const missing: MissingTranslation[] = [];
  walkTexts(definition, (path, text) => {
    if (text === '') return;
    const has = (locale: string) => (typeof text === 'string' ? locale === definition.defaultLocale : Boolean(text[locale]));
    const locales = definition.locales.filter((locale) => !has(locale));
    if (locales.length) missing.push({ path, locales });
  });
  return missing;
}
