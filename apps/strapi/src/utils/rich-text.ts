/**
 * Rich-text fields hold Tiptap JSON (the tiptap-editor custom field). Strapi's
 * `richtext` held Markdown: the seed data is still written in Markdown and is
 * converted as it is seeded, and a database from before the switch has its
 * Markdown values converted at boot (`migrateRichText`).
 */
import { TIPTAP_FIELD, richTextFieldValue } from '@cms/shared/rich-text';

interface Attribute {
  type: string;
  customField?: string;
  component?: string;
  components?: string[];
  repeatable?: boolean;
}

interface Schema {
  attributes: Record<string, Attribute>;
}

/** Strapi's schema of a content type or component uid. */
export type GetSchema = (uid: string) => Schema | undefined;

// Strapi swaps a custom field's `type` for the underlying one (`text`) when it loads the schema.
export const isRichTextAttribute = (attr: Attribute) => attr.customField === TIPTAP_FIELD;

/**
 * `data` (a document or component, as passed to the Document Service) with
 * every rich-text value, at any depth of components and dynamic zones,
 * converted from Markdown to Tiptap JSON. Values already in Tiptap JSON are
 * kept.
 */
export function convertRichTextData<T>(getSchema: GetSchema, uid: string, data: T): T {
  const schema = getSchema(uid);
  if (!schema || !data || typeof data !== 'object' || Array.isArray(data)) return data;
  const out: Record<string, unknown> = { ...(data as Record<string, unknown>) };
  for (const [name, attr] of Object.entries(schema.attributes)) {
    const value = out[name];
    if (value === undefined || value === null) continue;
    if (isRichTextAttribute(attr)) out[name] = richTextFieldValue(value);
    else if (attr.type === 'component' && attr.component) {
      out[name] = Array.isArray(value)
        ? value.map((item) => convertRichTextData(getSchema, attr.component!, item))
        : convertRichTextData(getSchema, attr.component, value);
    } else if (attr.type === 'dynamiczone' && Array.isArray(value)) {
      out[name] = value.map((item) =>
        item && typeof item === 'object' && typeof item.__component === 'string'
          ? convertRichTextData(getSchema, item.__component, item)
          : item,
      );
    }
  }
  return out as T;
}

/** A table column that holds a rich-text field. */
export interface RichTextColumn {
  uid: string;
  table: string;
  column: string;
}

/** Every rich-text column of the database, from Strapi's models and the database metadata. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function richTextColumns(strapi: any): RichTextColumn[] {
  const out: RichTextColumn[] = [];
  const models = { ...strapi.contentTypes, ...strapi.components } as Record<string, Schema>;
  for (const [uid, model] of Object.entries(models)) {
    const meta = strapi.db.metadata.get(uid);
    if (!meta) continue;
    for (const [name, attr] of Object.entries(model.attributes)) {
      if (!isRichTextAttribute(attr)) continue;
      const column = meta.attributes?.[name]?.columnName ?? name;
      out.push({ uid, table: meta.tableName, column });
    }
  }
  return out;
}

// What the editor saves: JSON.stringify of its document.
const DOC_PREFIX = '{"type":"doc"';

/**
 * Converts the Markdown values left in rich-text columns to Tiptap JSON, in
 * place, every row (drafts, published versions, every locale). Values already
 * converted are skipped by the query, so it can run at every boot (one query
 * per column once everything is converted) and also catches Markdown that
 * comes back later (a restored history version, an old dump). Returns the
 * number of values converted.
 */
/** Postgres undefined_table / undefined_column, SQLite "no such table/column". */
function isMissingRelation(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  return code === '42P01' || code === '42703' || /no such (table|column)/i.test(message ?? '');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function migrateRichText(knex: any, columns: RichTextColumn[], log: (message: string) => void = () => {}): Promise<number> {
  let converted = 0;
  for (const { table, column } of columns) {
    // No schema lookup (information_schema): hosted Postgres roles may not
    // read it. A table or column that is not there yet is skipped.
    let rows: Array<{ id: number; value: string }>;
    try {
      rows = await knex(table)
        .select('id', `${column} as value`)
        .whereNotNull(column)
        .whereNot(column, '')
        .whereNot(column, 'like', `${DOC_PREFIX}%`);
    } catch (error) {
      if (isMissingRelation(error)) continue;
      throw error;
    }
    let count = 0;
    for (const row of rows) {
      const next = richTextFieldValue(row.value);
      if (next === row.value) continue;
      await knex(table).where({ id: row.id }).update({ [column]: next });
      count++;
    }
    if (count) log(`${table}.${column}: ${count} Markdown value(s) converted to Tiptap JSON`);
    converted += count;
  }
  return converted;
}
