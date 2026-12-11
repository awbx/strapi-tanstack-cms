/**
 * What the canvas marks on its rows: definition errors (the local check,
 * the same code as the server's, plus what the server refused on save) and
 * texts not translated in the editing language. Plain data, no React.
 */
import { missingTranslations, type FormDefinition } from '@cms/forms';

import type { Selection } from './history.ts';
import { isTextPointer, pointerTarget } from './json.ts';

/** The key of a canvas row's selection: `f:<field path>` or `e:<element path>`. */
export const markKey = (selection: Selection): string => (selection ? (selection.kind === 'field' ? `f:${selection.path}` : `e:${selection.path.join('/')}`) : '');

export interface Marks {
  /** Errors per row key. */
  errors: Map<string, number>;
  /** Texts missing in the editing language, per row key. */
  untranslated: Map<string, number>;
  /** Texts missing per language (the language picker's counts). */
  missingByLocale: Record<string, number>;
}

/** The marks of a definition: `errorPointers` are JSON pointers of its errors (duplicates counted once). */
export function computeMarks(definition: FormDefinition, errorPointers: string[], locale: string): Marks {
  const errors = new Map<string, number>();
  for (const pointer of new Set(errorPointers)) {
    const key = markKey(pointerTarget(definition, pointer));
    if (key) errors.set(key, (errors.get(key) ?? 0) + 1);
  }
  const untranslated = new Map<string, number>();
  const missingByLocale: Record<string, number> = {};
  for (const missing of missingTranslations(definition)) {
    for (const code of missing.locales) missingByLocale[code] = (missingByLocale[code] ?? 0) + 1;
    if (!missing.locales.includes(locale)) continue;
    const pointer = `/${missing.path.join('/')}`;
    if (!isTextPointer(definition, pointer)) continue;
    const key = markKey(pointerTarget(definition, pointer));
    if (key) untranslated.set(key, (untranslated.get(key) ?? 0) + 1);
  }
  return { errors, untranslated, missingByLocale };
}

/**
 * The JSON pointers of a refused save: the server answers 400 with
 * `details.errors[].path` = `["definition", "schema", "properties", …]`.
 */
export function serverErrorPointers(details: unknown): string[] {
  const list = (details as { errors?: Array<{ path?: unknown }> } | undefined)?.errors;
  if (!Array.isArray(list)) return [];
  const escape = (part: unknown) => String(part).replace(/~/g, '~0').replace(/\//g, '~1');
  return list
    .map((item) => item?.path)
    .filter((path): path is unknown[] => Array.isArray(path) && path[0] === 'definition')
    .map((path) => `/${path.slice(1).map(escape).join('/')}`);
}
