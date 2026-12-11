/**
 * The JSON tab: the definition as text and back, and the definition
 * check's JSON pointers (`/schema/properties/email/format`) mapped to what
 * the visual builder selects (the `email` field, the element at a path).
 */
import { elementAt, isTranslatable, type ElementPath, type FormDefinition } from '@cms/forms';

import type { Selection } from './history.ts';

export const toText = (definition: FormDefinition) => JSON.stringify(definition, null, 2);

export type Parsed = { ok: true; definition: FormDefinition } | { ok: false; error: string };

/** The text as a definition, when it is JSON with the definition's shape (what it says inside is checked by `validateDefinition`). */
export function parseDefinition(text: string): Parsed {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, error: 'The definition must be a JSON object' };
  const object = value as Record<string, unknown>;
  if (typeof object.schema !== 'object' || object.schema === null) return { ok: false, error: '"schema" must be an object' };
  if (typeof object.uischema !== 'object' || object.uischema === null) return { ok: false, error: '"uischema" must be an object' };
  if (!Array.isArray(object.locales) || typeof object.defaultLocale !== 'string') return { ok: false, error: '"locales" and "defaultLocale" are required' };
  return { ok: true, definition: value as FormDefinition };
}

const unescape = (part: string) => part.replace(/~1/g, '/').replace(/~0/g, '~');

/** What a JSON pointer of the definition is about, for "go to" links and the canvas's error marks. */
export function pointerTarget(definition: FormDefinition, pointer: string): Selection {
  const parts = pointer.split('/').slice(1).map(unescape);
  if (parts[0] === 'schema') {
    const names: string[] = [];
    let index = 1;
    while (parts[index] === 'properties' && parts[index + 1] !== undefined) {
      names.push(parts[index + 1]);
      index += 2;
      // Into a repeater's item.
      if (parts[index] === 'items' && parts[index + 1] === 'properties') index += 1;
      else break;
    }
    return names.length ? { kind: 'field', path: names.join('.') } : null;
  }
  if (parts[0] === 'uischema') {
    const path: ElementPath = [];
    for (let index = 1; index < parts.length; index += 1) {
      if (parts[index] === 'elements' && /^\d+$/.test(parts[index + 1] ?? '')) {
        path.push(Number(parts[index + 1]));
        index += 1;
      } else if (parts[index] === 'options' && parts[index + 1] === 'detail') {
        path.push('detail');
        index += 1;
      } else break;
    }
    // A repeater's detail layout itself is not selectable: its Control is.
    while (path.length && path[path.length - 1] === 'detail') path.pop();
    return path.length && elementAt(definition.uischema, path) ? { kind: 'element', path } : null;
  }
  return null;
}

/** Whether a pointer is about a text (a translation problem): shown with the language switcher too. */
export function isTextPointer(definition: FormDefinition, pointer: string): boolean {
  let at: unknown = definition;
  for (const part of pointer.split('/').slice(1).map(unescape)) {
    if (typeof at !== 'object' || at === null) return false;
    at = (at as Record<string, unknown>)[part];
  }
  return isTranslatable(at);
}
