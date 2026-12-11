/**
 * Answer piping (SPEC.md §6): `{{name}}` in a text is replaced by the
 * answer to `name`, as text (choice labels, names of countries…).
 *
 *   Thanks {{fullName.first}}!          a part of a composite
 *   Hello {{nickname | there}}          a fallback when empty
 *   {{attendees | 0}} attendees         a repeater counts as its number of items
 *   \{{ not a reference }}              a literal "{{"
 *
 * The result is plain text: renderers must escape it, never inject it as HTML.
 */
import { readPath } from './expression.ts';
import { fieldTypeOf } from './fields.ts';
import { formatAnswer } from './format.ts';
import type { JsonSchema, ResolvedForm } from './types.ts';
import { schemaAt } from './walk.ts';

const REFERENCE = /(\\?)\{\{\s*([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g;

/** The references a text pipes in (`["fullName.first", "plan"]`). */
export function pipedReferences(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(REFERENCE)) if (!match[1]) found.add(match[2]);
  return [...found];
}

/** Formats one referenced value: with its field's type when the path is a field, else as is. */
function formatReference(schema: JsonSchema, path: string[], value: unknown, locale: string): string {
  if (value === undefined || value === null || value === '') return '';
  const fieldSchema = schemaAt(schema, path);
  const type = fieldTypeOf(fieldSchema);
  if (type === 'repeater' && Array.isArray(value)) return String(value.length);
  if (type) return formatAnswer(type, fieldSchema, value, locale);
  // A part of a composite (`fullName.first`, `address.country`).
  if (path.length > 1 && path[path.length - 1] === 'country' && typeof value === 'string') {
    return formatAnswer('country', undefined, value, locale);
  }
  if (Array.isArray(value)) return value.map(String).join(', ');
  return typeof value === 'object' ? '' : String(value);
}

/** Replaces every `{{reference}}` with the answer (as text) in the form's locale. */
export function pipe(text: string, form: Pick<ResolvedForm, 'schema' | 'locale'>, answers: unknown): string {
  if (!text.includes('{{')) return text;
  return text.replace(REFERENCE, (_match, escaped: string, reference: string, fallback: string | undefined) => {
    if (escaped) return _match.slice(1);
    const path = reference.split('.');
    const value = formatReference(form.schema, path, readPath(answers, path), form.locale);
    return value === '' ? (fallback ?? '') : value;
  });
}
