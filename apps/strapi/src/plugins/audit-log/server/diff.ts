/**
 * Which fields an update changed, by name only. Pure functions over Strapi's
 * schemas (passed in as `getModel`), so they are unit tested without Strapi
 * (diff.test.ts). No relative imports: the tests load this file directly.
 *
 * The entry is read before and after the update with the fields the update
 * sent, populated deep enough to compare: relations and media as ids,
 * components and dynamic zones recursively (database ids dropped, since
 * Strapi may recreate component rows on save).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Attribute = Record<string, any>;
export type GetModel = (uid: string) => { attributes: Record<string, Attribute> } | undefined;

/** System fields: never reported as changed. */
export const IGNORED_FIELDS = new Set(['id', 'documentId', 'createdAt', 'updatedAt', 'publishedAt', 'createdBy', 'updatedBy', 'locale', 'localizations']);

/** Components nested deeper than this are compared at this depth only. */
const MAX_DEPTH = 5;

const isMorph = (attribute: Attribute) => attribute.type === 'relation' && String(attribute.relation ?? '').startsWith('morph');

/** Attributes that need a populate (not stored in the entry's own row). */
export const isNested = (attribute: Attribute | undefined) =>
  Boolean(attribute) && ['relation', 'media', 'component', 'dynamiczone'].includes(attribute!.type) && !isMorph(attribute!);

/** The fields of `keys` worth comparing (known attributes, not system fields). */
export function comparableKeys(getModel: GetModel, uid: string, keys: string[]): string[] {
  const attributes = getModel(uid)?.attributes ?? {};
  return [...new Set(keys)].filter((key) => attributes[key] && !IGNORED_FIELDS.has(key) && !isMorph(attributes[key]));
}

/** A Document Service `populate` for these fields of `uid` (relations and media as ids, components deep). */
export function populateFor(getModel: GetModel, uid: string, keys: string[], depth = 0): Record<string, unknown> {
  const attributes = getModel(uid)?.attributes ?? {};
  const populate: Record<string, unknown> = {};
  for (const key of keys) {
    const attribute = attributes[key];
    if (!isNested(attribute)) continue;
    if (attribute.type === 'relation' || attribute.type === 'media') {
      populate[key] = { fields: ['id'] };
    } else if (attribute.type === 'component') {
      populate[key] = componentPopulate(getModel, attribute.component, depth);
    } else {
      const on: Record<string, unknown> = {};
      for (const component of attribute.components ?? []) on[component] = componentPopulate(getModel, component, depth);
      populate[key] = { on };
    }
  }
  return populate;
}

function componentPopulate(getModel: GetModel, uid: string, depth: number): unknown {
  const attributes = getModel(uid)?.attributes ?? {};
  const nested = Object.keys(attributes).filter((key) => isNested(attributes[key]));
  if (!nested.length || depth + 1 >= MAX_DEPTH) return true;
  return { populate: populateFor(getModel, uid, nested, depth + 1) };
}

const idOf = (value: unknown) => (value && typeof value === 'object' && 'id' in value ? (value as { id: unknown }).id : value);

/** A comparable form of one attribute's value. */
export function normalizeValue(getModel: GetModel, attribute: Attribute, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  switch (attribute.type) {
    case 'relation':
    case 'media':
      return Array.isArray(value) ? value.map(idOf) : idOf(value);
    case 'component':
      return Array.isArray(value) ? value.map((item) => normalizeEntry(getModel, attribute.component, item)) : normalizeEntry(getModel, attribute.component, value);
    case 'dynamiczone':
      return (Array.isArray(value) ? value : []).map((item) => {
        // The Document Service names the component `__component`, the query engine `__type`.
        const component = item?.__component ?? item?.__type;
        return { __component: component, ...(normalizeEntry(getModel, component, item) ?? {}) };
      });
    default:
      return value instanceof Date ? value.toISOString() : value;
  }
}

function normalizeEntry(getModel: GetModel, uid: string, entry: unknown): Record<string, unknown> | null {
  if (!entry || typeof entry !== 'object') return null;
  const attributes = getModel(uid)?.attributes ?? {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(attributes).sort()) {
    if (IGNORED_FIELDS.has(key) || isMorph(attributes[key])) continue;
    out[key] = normalizeValue(getModel, attributes[key], (entry as Record<string, unknown>)[key]);
  }
  return out;
}

/** JSON with sorted object keys: two equal values give the same text. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  );
}

/** The names of `keys` whose value differs between the two versions of the entry. */
export function changedFields(getModel: GetModel, uid: string, keys: string[], before: Record<string, unknown> | null, after: Record<string, unknown> | null): string[] {
  const attributes = getModel(uid)?.attributes ?? {};
  return comparableKeys(getModel, uid, keys).filter(
    (key) => stableJson(normalizeValue(getModel, attributes[key], before?.[key])) !== stableJson(normalizeValue(getModel, attributes[key], after?.[key])),
  );
}
