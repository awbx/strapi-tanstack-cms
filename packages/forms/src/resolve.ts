/**
 * `resolveForm(definition, locale)` (SPEC.md §3): plain JSON Schema 2020-12
 * and a JSON Forms UI schema for one locale. Every text becomes a string
 * (falling back to the default locale), the built-in `$defs` are added,
 * and objects refuse unknown properties. `x-cms` keys stay: renderers that
 * do not know them ignore them.
 */
import { ensureDefs, fieldTypeOf } from './fields.ts';
import { pickLocale, translate, walkTexts } from './i18n.ts';
import { defaultText } from './messages.ts';
import type { FormDefinition, JsonSchema, ResolvedForm } from './types.ts';
import { FORMAT_VERSION } from './types.ts';

export const JSON_SCHEMA_DIALECT = 'https://json-schema.org/draft/2020-12/schema';

/** Root and repeater items (and objects without an explicit choice) accept only their declared properties. */
function closeObjects(schema: JsonSchema) {
  if (schema.type === 'object' && schema.properties && schema.additionalProperties === undefined) schema.additionalProperties = false;
  for (const child of Object.values(schema.properties ?? {})) {
    if (fieldTypeOf(child) === 'repeater' && child.items) closeObjects(child.items);
  }
}

export function resolveForm(definition: FormDefinition, requestedLocale?: string | null): ResolvedForm {
  const locale = pickLocale(definition, requestedLocale);
  const copy = structuredClone(definition) as FormDefinition;
  walkTexts(copy, (_path, text, set) => set(translate(text, locale, copy.defaultLocale)));
  const schema: JsonSchema = { $schema: JSON_SCHEMA_DIALECT, ...ensureDefs(copy.schema) };
  // ensureDefs adds builtins with their own (translatable) titles: resolve those too.
  walkTexts({ ...copy, schema, uischema: { type: 'VerticalLayout', elements: [] }, settings: {} }, (_path, text, set) => set(translate(text, locale, copy.defaultLocale)));
  closeObjects(schema);
  const settings = copy.settings ?? {};
  const text = (key: 'submitLabel' | 'nextLabel' | 'previousLabel') => (typeof settings[key] === 'string' && settings[key] ? (settings[key] as string) : defaultText(key, locale));
  return {
    version: FORMAT_VERSION,
    locale,
    defaultLocale: copy.defaultLocale,
    locales: [...copy.locales],
    schema,
    uischema: copy.uischema,
    settings: {
      submitLabel: text('submitLabel'),
      nextLabel: text('nextLabel'),
      previousLabel: text('previousLabel'),
      progress: settings.progress ?? 'steps',
      resume: settings.resume ?? true,
    },
  };
}
