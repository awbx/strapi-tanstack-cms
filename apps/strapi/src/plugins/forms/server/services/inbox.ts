/**
 * Submissions in the admin: the list (filters, search, sort, pages), one
 * submission with its files, status, notes and assignee, bulk actions,
 * deletion and the exports.
 *
 * Filtering and search run in the database on plain columns (status,
 * assignee, version, language, dates, `searchText` with `$containsi`), the
 * same query on Postgres and SQLite: no JSON operators, no generated
 * column, no full-text index to maintain per engine. Filters on one answer
 * (`answers[field]=value`) need the JSON: they run in the app over at most
 * ANSWER_SCAN_LIMIT rows matched by the other filters (newest first), and
 * the response says when it stopped there (`meta.truncated`).
 */
import { PassThrough, type Readable } from 'node:stream';

import { errors } from '@strapi/utils';
import JSZip from 'jszip';
import { z } from 'zod';

import { choiceOptions, formatAnswer, listFields, resolveForm, summarizeAnswers, type FormDefinition, type ResolvedForm } from '@cms/forms';

import { SUBMISSION_STATUSES, SUBMISSION_UID } from '../../shared/constants';
import { csvLine, maskPasswords, SHEET_END, SHEET_START, XLSX_PARTS, xlsxRow, type FormRow } from '../rules';
import { getService, type Strapi } from '../utils';

export const ANSWER_SCAN_LIMIT = 5000;
const EXPORT_BATCH = 500;

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  submissionStatus: z.union([z.enum(SUBMISSION_STATUSES), z.literal('all')]).optional(),
  /** An admin user id, `me` or `none`. */
  assignee: z.union([z.coerce.number().int().positive(), z.enum(['me', 'none'])]).optional(),
  version: z.coerce.number().int().positive().optional(),
  language: z.string().max(20).optional(),
  from: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  to: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
  q: z.string().max(200).optional(),
  /** A column, or an answer (`answers.<field path>:asc|desc`, sorted in the app over the scanned rows like answer filters). */
  sort: z
    .union([z.enum(['createdAt:desc', 'createdAt:asc', 'updatedAt:desc', 'submissionStatus:asc', 'submissionStatus:desc']), z.string().regex(/^answers\.[A-Za-z][A-Za-z0-9_.]{0,200}:(asc|desc)$/)])
    .default('createdAt:desc'),
  answers: z.record(z.string().max(200), z.string().max(200)).optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export const updateSchema = z.strictObject({
  submissionStatus: z.enum(SUBMISSION_STATUSES).optional(),
  /** Admin user id; null unassigns. */
  assignee: z.number().int().positive().nullable().optional(),
  /** Appends a note. */
  note: z.string().trim().min(1).max(5000).optional(),
});

export const bulkSchema = z.strictObject({
  ids: z.array(z.string().max(100)).min(1).max(500),
  action: z.enum(['status', 'assign', 'delete']),
  submissionStatus: z.enum(SUBMISSION_STATUSES).optional(),
  assignee: z.number().int().positive().nullable().optional(),
});

const fieldErrors = (issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) =>
  issues.map((issue) => ({ path: issue.path.map(String), message: issue.message, name: 'ValidationError' }));

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) throw new errors.ValidationError('Invalid request', { errors: fieldErrors(parsed.error.issues) });
  return parsed.data;
}

const endOfDay = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T23:59:59.999Z`) : new Date(value));

/** An answer as text for a filter (selected values, numbers, booleans). */
const answerAt = (answers: Record<string, unknown>, path: string) =>
  path.split('.').reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), answers);
/** Orders answers for a sort on a field: empty last, numbers as numbers, the rest as text. */
export function compareAnswers(a: unknown, b: unknown): number {
  const empty = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const text = (value: unknown) => (typeof value === 'object' ? JSON.stringify(value) : String(value));
  return text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: 'base' });
}

/** Without the definition: any stored password hash becomes "set". */
const hideHashes = (value: unknown): any => // eslint-disable-line @typescript-eslint/no-explicit-any
  typeof value === 'string' && value.startsWith('scrypt$')
    ? 'set'
    : Array.isArray(value)
      ? value.map(hideHashes)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, hideHashes(inner)]))
        : value;

const matchesAnswer = (value: unknown, wanted: string): boolean =>
  Array.isArray(value) ? value.some((item) => matchesAnswer(item, wanted)) : value !== undefined && value !== null && String(value).toLowerCase() === wanted.toLowerCase();

export default ({ strapi }: { strapi: Strapi }) => {
  const submissions = () => strapi.db.query(SUBMISSION_UID);
  const resolvedCache = new Map<string, ResolvedForm>();

  async function resolvedFor(form: FormRow, version: number, locale?: string): Promise<ResolvedForm | null> {
    const key = `${form.id}:${version}:${locale ?? ''}`;
    if (resolvedCache.has(key)) return resolvedCache.get(key)!;
    const definition: FormDefinition | null = await getService('forms').published({ id: form.id, version });
    if (!definition) return null;
    const resolved = resolveForm(definition, locale);
    resolvedCache.set(key, resolved);
    if (resolvedCache.size > 200) resolvedCache.delete(resolvedCache.keys().next().value as string);
    return resolved;
  }

  function whereOf(form: FormRow, query: ListQuery, adminId: number) {
    const and: Record<string, unknown>[] = [{ form: { id: form.id } }];
    // Spam only when asked for.
    if (query.submissionStatus && query.submissionStatus !== 'all') and.push({ submissionStatus: query.submissionStatus });
    else if (!query.submissionStatus) and.push({ submissionStatus: { $ne: 'spam' } });
    if (query.assignee === 'me') and.push({ assignee: { id: adminId } });
    else if (query.assignee === 'none') and.push({ assignee: { id: { $null: true } } });
    else if (typeof query.assignee === 'number') and.push({ assignee: { id: query.assignee } });
    if (query.version) and.push({ version: query.version });
    if (query.language) and.push({ language: query.language });
    if (query.from) and.push({ createdAt: { $gte: new Date(query.from) } });
    if (query.to) and.push({ createdAt: { $lte: endOfDay(query.to) } });
    for (const word of (query.q ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8)) {
      and.push({ $or: [{ searchText: { $containsi: word } }, { email: { $containsi: word } }, { documentId: word }] });
    }
    return { $and: and };
  }

  const orderOf = (sort: ListQuery['sort']) => {
    const [field, direction] = sort.split(':');
    if (field.startsWith('answers.')) return [{ createdAt: 'desc' }, { id: 'desc' }];
    return [{ [field]: direction }, { id: direction === 'asc' ? 'asc' : 'desc' }];
  };

  /**
   * Columns of the table: every top-level field of every published version
   * (newest version's label and type first), `removed` when the current
   * version no longer has it. Passwords are left out.
   */
  async function tableFields(form: FormRow) {
    const fields: Array<{ path: string; label: string; type: string; removed: boolean; options?: Array<{ value: string; label: string }> }> = [];
    const seen = new Set<string>();
    for (let version = form.version; version >= 1; version -= 1) {
      const resolved = await resolvedFor(form, version, undefined);
      if (!resolved) continue;
      for (const field of listFields(resolved)) {
        if (field.parent || field.type === 'password' || seen.has(field.path)) continue;
        seen.add(field.path);
        const options = choiceOptions(field.schema).map((option) => ({ value: option.value, label: typeof option.label === 'string' ? option.label : option.value }));
        fields.push({
          path: field.path,
          label: (typeof field.schema.title === 'string' && field.schema.title) || field.name,
          type: field.type,
          removed: version !== form.version,
          ...(options.length ? { options } : {}),
        });
      }
    }
    return fields;
  }

  const listItem = (row: Record<string, any>, resolved: ResolvedForm | null) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
    id: row.documentId,
    submissionStatus: row.submissionStatus,
    version: row.version,
    language: row.language,
    email: row.email ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    assignee: row.assignee ? { id: row.assignee.id, name: [row.assignee.firstname, row.assignee.lastname].filter(Boolean).join(' ') || row.assignee.email } : null,
    // Every top-level answer as text (passwords left out): the table's field columns.
    cells: resolved
      ? Object.fromEntries(summarizeAnswers(resolved, row.answers ?? {}).filter((answer) => answer.type !== 'password' && answer.text).map((answer) => [answer.path, answer.text.slice(0, 500)]))
      : {},
    // The first answers, for the list's columns.
    preview: resolved ? summarizeAnswers(resolved, row.answers ?? {}).filter((answer) => answer.type !== 'password' && answer.text).slice(0, 3).map((answer) => ({ label: answer.label, text: answer.text.slice(0, 200) })) : [],
  });

  const service = {
    parseListQuery: (raw: Record<string, unknown>) => {
      const answers: Record<string, string> = {};
      for (const [key, value] of Object.entries(raw)) {
        const match = /^answers\[(.+)\]$/.exec(key);
        if (match && typeof value === 'string') answers[match[1]] = value;
      }
      const object = raw.answers && typeof raw.answers === 'object' ? (raw.answers as Record<string, string>) : answers;
      return parse(listQuerySchema, { ...raw, answers: Object.keys(object).length ? object : undefined });
    },

    async list(form: FormRow, query: ListQuery, adminId: number) {
      const where = whereOf(form, query, adminId);
      const populate = { assignee: { select: ['id', 'firstname', 'lastname', 'email'] } };
      const orderBy = orderOf(query.sort);
      const offset = (query.page - 1) * query.pageSize;
      let rows: Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
      let total: number;
      let truncated = false;
      const answerSort = query.sort.startsWith('answers.') ? { path: query.sort.slice('answers.'.length).split(':')[0], desc: query.sort.endsWith(':desc') } : null;
      if ((query.answers && Object.keys(query.answers).length) || answerSort) {
        const candidates = await submissions().findMany({ where, orderBy, populate, limit: ANSWER_SCAN_LIMIT + 1 });
        truncated = candidates.length > ANSWER_SCAN_LIMIT;
        const matching = candidates.slice(0, ANSWER_SCAN_LIMIT).filter((row: { answers: Record<string, unknown> }) =>
          Object.entries(query.answers ?? {}).every(([path, wanted]) => matchesAnswer(answerAt(row.answers ?? {}, path), wanted)),
        );
        if (answerSort) {
          matching.sort((a: { answers: Record<string, unknown> }, b: { answers: Record<string, unknown> }) => {
            const order = compareAnswers(answerAt(a.answers ?? {}, answerSort.path), answerAt(b.answers ?? {}, answerSort.path));
            // Empty answers stay last both ways.
            const emptyA = answerAt(a.answers ?? {}, answerSort.path) === undefined;
            const emptyB = answerAt(b.answers ?? {}, answerSort.path) === undefined;
            return answerSort.desc && emptyA === emptyB ? -order : order;
          });
        }
        total = matching.length;
        rows = matching.slice(offset, offset + query.pageSize);
      } else {
        [rows, total] = await Promise.all([submissions().findMany({ where, orderBy, populate, offset, limit: query.pageSize }), submissions().count({ where })]);
      }
      const items = [];
      for (const row of rows) items.push(listItem(row, await resolvedFor(form, row.version, row.language)));
      return {
        data: items,
        meta: { pagination: { page: query.page, pageSize: query.pageSize, total, pageCount: Math.ceil(total / query.pageSize) }, truncated, fields: await tableFields(form) },
      };
    },

    /** A submission of a form the admin sees (null otherwise). */
    async find(documentId: string) {
      return submissions().findOne({
        where: { documentId },
        populate: { form: true, assignee: { select: ['id', 'firstname', 'lastname', 'email'] }, user: { select: ['id', 'username', 'email'] } },
      });
    },

    async detail(row: Record<string, any>) { // eslint-disable-line @typescript-eslint/no-explicit-any
      const resolved = await resolvedFor(row.form, row.version, row.form?.definition?.defaultLocale);
      const files = await getService('files').forSubmission(row.id);
      return {
        id: row.documentId,
        form: { id: row.form.id, name: row.form.name, slug: row.form.slug },
        version: row.version,
        submissionStatus: row.submissionStatus,
        spamReason: row.spamReason ?? null,
        language: row.language,
        sourcePage: row.sourcePage,
        email: row.email,
        user: row.user ? { id: row.user.id, username: row.user.username, email: row.user.email } : null,
        assignee: row.assignee ?? null,
        notes: row.notes ?? [],
        notified: row.notified ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        // Password and PIN answers are stored hashed: shown as "set", never the hash.
        answers: resolved ? maskPasswords(resolved, row.answers ?? {}, 'set') : hideHashes(row.answers ?? {}),
        summary: resolved ? summarizeAnswers(resolved, row.answers ?? {}).map(({ path, label, type, text }) => ({ path, label, type, text })) : [],
        files: files.map((file: Record<string, unknown>) => ({ ref: file.ref, field: file.field, name: file.name, type: file.mime, size: file.size })),
      };
    },

    async update(row: Record<string, any>, input: z.infer<typeof updateSchema>, author: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
      const data: Record<string, unknown> = {};
      if (input.submissionStatus) data.submissionStatus = input.submissionStatus;
      // Spam does not count as an answer: the person may answer again.
      if (input.submissionStatus === 'spam') data.dedupeKey = null;
      if (input.assignee !== undefined) data.assignee = input.assignee;
      if (input.note) data.notes = [...(row.notes ?? []), { at: new Date().toISOString(), author, text: input.note }];
      await submissions().update({ where: { id: row.id }, data });
      if (input.submissionStatus && (input.submissionStatus === 'spam') !== (row.submissionStatus === 'spam')) await getService('submissions').recount(row.form.id);
      return Object.keys(data);
    },

    /** Applies a bulk action to the given submissions of this form; returns how many changed. */
    async bulk(form: FormRow, input: z.infer<typeof bulkSchema>) {
      const rows = await submissions().findMany({ where: { form: { id: form.id }, documentId: { $in: input.ids } }, select: ['id', 'documentId'] });
      const ids = rows.map((row: { id: number }) => row.id);
      if (!ids.length) return 0;
      if (input.action === 'delete') {
        await service.deleteRows(form.id, ids);
      } else if (input.action === 'status') {
        if (!input.submissionStatus) throw new errors.ValidationError('Choose a status');
        await submissions().updateMany({ where: { id: { $in: ids } }, data: { submissionStatus: input.submissionStatus, ...(input.submissionStatus === 'spam' && { dedupeKey: null }) } });
        await getService('submissions').recount(form.id);
      } else {
        // One by one: the query engine's updateMany does not set relations.
        for (const id of ids) await submissions().update({ where: { id }, data: { assignee: input.assignee ?? null } });
      }
      return ids.length;
    },

    /** Deletes submissions with their files and webhook deliveries. */
    async deleteRows(formId: number | null, ids: number[]) {
      if (!ids.length) return 0;
      await getService('files').deleteWhere({ submission: { id: { $in: ids } } });
      await strapi.db.query('plugin::forms.webhook-delivery').deleteMany({ where: { submission: { id: { $in: ids } } } });
      await submissions().deleteMany({ where: { id: { $in: ids } } });
      if (formId) await getService('submissions').recount(formId);
      return ids.length;
    },

    /** Columns of an export: fixed ones, then one per field of the current version (repeaters as one cell). */
    async exportColumns(form: FormRow) {
      const resolved = await resolvedFor(form, form.version, undefined);
      const fields = resolved ? listFields(resolved).filter((field) => !field.parent && field.type !== 'password') : [];
      return { resolved, fields };
    },

    /**
     * Rows as they are read, in batches (the whole result is never in
     * memory): CSV text, or an XLSX whose sheet is streamed into the zip.
     * Every cell is formula-safe.
     */
    async export(form: FormRow, query: ListQuery, adminId: number, format: 'csv' | 'xlsx'): Promise<{ stream: Readable; count: () => number }> {
      const { resolved, fields } = await service.exportColumns(form);
      const labels = ['ID', 'Created', 'Status', 'Language', 'Version', 'Email', 'Page', 'Assignee', ...fields.map((field) => (typeof field.schema.title === 'string' && field.schema.title) || field.name), 'Other answers'];
      const where = whereOf(form, query, adminId);
      const filterAnswers = query.answers && Object.keys(query.answers).length ? query.answers : null;
      let exported = 0;
      const known = new Set(fields.map((field) => field.name));

      async function* rows() {
        let lastId = 0;
        let scanned = 0;
        for (;;) {
          const batch = await submissions().findMany({
            where: { $and: [where, { id: { $gt: lastId } }] },
            orderBy: { id: 'asc' },
            limit: EXPORT_BATCH,
            populate: { assignee: { select: ['firstname', 'lastname', 'email'] } },
          });
          if (!batch.length) return;
          for (const row of batch) {
            lastId = row.id;
            scanned += 1;
            if (filterAnswers && !Object.entries(filterAnswers).every(([path, wanted]) => matchesAnswer(answerAt(row.answers ?? {}, path), wanted))) continue;
            const answers = row.answers ?? {};
            const other = Object.fromEntries(Object.entries(answers).filter(([key]) => !known.has(key)));
            exported += 1;
            yield [
              row.documentId,
              new Date(row.createdAt).toISOString(),
              row.submissionStatus,
              row.language,
              row.version,
              row.email,
              row.sourcePage,
              row.assignee ? [row.assignee.firstname, row.assignee.lastname].filter(Boolean).join(' ') || row.assignee.email : '',
              ...fields.map((field) => (resolved ? formatAnswer(field.type, field.schema, answers[field.name], resolved.locale) : '')),
              Object.keys(other).length ? JSON.stringify(other) : '',
            ];
          }
          if (filterAnswers && scanned >= 100_000) return;
        }
      }

      if (format === 'csv') {
        const out = new PassThrough();
        (async () => {
          out.write('﻿' + csvLine(labels));
          for await (const cells of rows()) if (!out.write(csvLine(cells))) await new Promise((resolve) => out.once('drain', resolve));
          out.end();
        })().catch((error) => out.destroy(error));
        return { stream: out, count: () => exported };
      }
      const sheet = new PassThrough();
      (async () => {
        sheet.write(SHEET_START);
        sheet.write(xlsxRow(1, labels));
        let index = 1;
        for await (const cells of rows()) {
          index += 1;
          if (!sheet.write(xlsxRow(index, cells))) await new Promise((resolve) => sheet.once('drain', resolve));
        }
        sheet.end(SHEET_END);
      })().catch((error) => sheet.destroy(error));
      const zip = new JSZip();
      for (const [name, content] of Object.entries(XLSX_PARTS)) zip.file(name, content);
      zip.file('xl/worksheets/sheet1.xml', sheet as unknown as NodeJS.ReadableStream);
      const stream = zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE' }) as unknown as Readable;
      return { stream, count: () => exported };
    },
  };
  return service;
};
