/**
 * What publishing changes: the draft compared with the published version,
 * field by field (added, removed, type, label, required, options,
 * validation, logic), plus steps, locales and form settings. Shown before
 * publishing a new version.
 */
import { choiceOptions, listFields, stepsOf, translate, type FieldInfo, type FormDefinition } from '@cms/forms';

export type ChangeKind = 'added' | 'removed' | 'type' | 'label' | 'required' | 'options' | 'validation' | 'logic' | 'moved' | 'texts';

export interface FieldChange {
  kind: ChangeKind;
  path: string;
  label: string;
  detail?: string;
}

export interface DefinitionDiff {
  fields: FieldChange[];
  steps?: { from: number; to: number };
  locales?: { added: string[]; removed: string[] };
  settings: boolean;
  /** Structure, text or logic changes not tied to one field (headings, sections, skip logic). */
  layout: boolean;
  /** Nothing differs. */
  same: boolean;
}

const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, inner) => (inner && typeof inner === 'object' && !Array.isArray(inner) ? Object.fromEntries(Object.keys(inner).sort().map((key) => [key, inner[key]])) : inner));

const VALIDATION_KEYS = ['minLength', 'maxLength', 'pattern', 'minimum', 'maximum', 'multipleOf', 'minItems', 'maxItems', 'format', 'default', 'const'];
const pick = (schema: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((key) => schema[key] !== undefined).map((key) => [key, schema[key]]));

/** Changes from `before` (published; null: never published) to `after` (the draft). */
export function diffDefinitions(before: FormDefinition | null, after: FormDefinition): DefinitionDiff {
  const label = (field: FieldInfo, definition: FormDefinition) => translate(field.schema.title, definition.defaultLocale, definition.defaultLocale) || field.name;
  const afterFields = listFields(after);
  if (!before) {
    return { fields: afterFields.map((field) => ({ kind: 'added', path: field.path, label: label(field, after) })), settings: false, layout: false, same: afterFields.length === 0 };
  }
  const beforeFields = new Map(listFields(before).map((field) => [field.path, field]));
  const changes: FieldChange[] = [];
  const order = (fields: FieldInfo[]) => fields.map((field) => field.path).join(',');
  const beforeOrder = order([...beforeFields.values()].filter((field) => afterFields.some((other) => other.path === field.path)));
  const afterOrder = order(afterFields.filter((field) => beforeFields.has(field.path)));
  for (const field of afterFields) {
    const old = beforeFields.get(field.path);
    const name = label(field, after);
    if (!old) {
      changes.push({ kind: 'added', path: field.path, label: name });
      continue;
    }
    if (old.type !== field.type) changes.push({ kind: 'type', path: field.path, label: name, detail: `${old.type} → ${field.type}` });
    if (stable(old.schema.title) !== stable(field.schema.title)) changes.push({ kind: 'label', path: field.path, label: name, detail: `${label(old, before)} → ${name}` });
    if (old.required !== field.required) changes.push({ kind: 'required', path: field.path, label: name, detail: field.required ? 'required' : 'optional' });
    if (stable(choiceOptions(old.schema).map((option) => option.value)) !== stable(choiceOptions(field.schema).map((option) => option.value))) {
      changes.push({ kind: 'options', path: field.path, label: name });
    } else if (stable(choiceOptions(old.schema)) !== stable(choiceOptions(field.schema))) {
      changes.push({ kind: 'texts', path: field.path, label: name });
    }
    if (stable(pick(old.schema, VALIDATION_KEYS)) !== stable(pick(field.schema, VALIDATION_KEYS))) changes.push({ kind: 'validation', path: field.path, label: name });
    const logic = (info: FieldInfo) => stable({ rule: info.control?.rule, requiredWhen: info.control?.['x-cms']?.requiredWhen, formula: info.schema['x-cms']?.formula });
    if (logic(old) !== logic(field)) changes.push({ kind: 'logic', path: field.path, label: name });
  }
  for (const [path, old] of beforeFields) {
    if (!afterFields.some((field) => field.path === path)) changes.push({ kind: 'removed', path, label: label(old, before) });
  }
  if (beforeOrder !== afterOrder) changes.push({ kind: 'moved', path: '', label: '' });
  const stepsBefore = stepsOf(before.uischema).length;
  const stepsAfter = stepsOf(after.uischema).length;
  const added = after.locales.filter((locale) => !before.locales.includes(locale));
  const removed = before.locales.filter((locale) => !after.locales.includes(locale));
  const settings = stable(before.settings ?? {}) !== stable(after.settings ?? {});
  const same = stable(before) === stable(after);
  const fieldsChanged = changes.length > 0;
  return {
    fields: changes,
    ...(stepsBefore !== stepsAfter ? { steps: { from: stepsBefore, to: stepsAfter } } : {}),
    ...(added.length || removed.length ? { locales: { added, removed } } : {}),
    settings,
    // Anything else (headings, paragraphs, sections, skip logic, field texts such as help).
    layout: !same && !fieldsChanged && !settings && stepsBefore === stepsAfter && !added.length && !removed.length,
    same,
  };
}
