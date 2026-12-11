/**
 * Form files: uploaded before the submission (POST /api/forms/:slug/files
 * answers a reference), checked and attached when the submission is stored,
 * read back by staff only (admin download route). Never in the Media
 * Library; bytes in the private storage (../storage.ts).
 *
 * Abuse of anonymous uploads (filling the storage with files no submission
 * uses) is bounded: an upload needs the ticket of POST .../start (the
 * controller), unused uploads are capped per IP, per form and in all
 * (`uploadQuota`, summed in the database: every replica sees the same), and
 * purged after `orphanHours` (2) by a cron job every 15 minutes, batch after
 * batch until none is left. A submission's files go with it (deletion,
 * retention, GDPR erasure).
 */
import crypto from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';

import { submissionError, type FieldError, type FileUse, type ResolvedForm } from '@cms/forms';

import { FILE_UID } from '../../shared/constants';
import type { FormsConfig } from '../config';
import { fileRef, type FormRow } from '../rules';
import { accepts, safeFileName, sniff, storedFileName } from '../sniff';
import { createStorage, type FileStorage } from '../storage';
import { columnOf, refuse, settings, type Strapi } from '../utils';

export interface UploadedFile {
  filepath: string;
  originalFilename?: string | null;
  size: number;
}

export interface FileRow {
  id: number;
  ref: string;
  field: string;
  name: string;
  mime: string;
  size: number;
  storageKey: string;
  createdAt?: string | Date;
}

export default ({ strapi }: { strapi: Strapi }) => {
  const files = () => strapi.db.query(FILE_UID);
  let storage: FileStorage | undefined;
  let storageConfig: FormsConfig['storage'] | undefined;
  const store = () => {
    const config = settings().storage;
    if (!storage || storageConfig !== config) {
      storage = createStorage(settings());
      storageConfig = config;
    }
    return storage;
  };

  async function removeRows(rows: FileRow[]) {
    for (const row of rows) {
      try {
        await store().delete(row.storageKey);
      } catch (error) {
        strapi.log.warn(`[forms] file ${row.id} bytes not deleted: ${(error as Error).message}`);
      }
    }
    if (rows.length) await files().deleteMany({ where: { id: { $in: rows.map((row) => row.id) } } });
    return rows.length;
  }

  /** Bytes and files of unused uploads younger than `orphanHours` (per IP, per form, in all). */
  async function unusedUploads(filter: { ipHash?: string; formId?: number }) {
    const column = (attribute: string) => columnOf(FILE_UID, attribute).column;
    const { table } = columnOf(FILE_UID, 'size');
    const cutoff = new Date(Date.now() - settings().orphanHours * 3600_000);
    let query = strapi.db.connection(table).whereNull(column('attachedAt')).andWhere(column('createdAt'), '>', cutoff);
    if (filter.ipHash) query = query.andWhere(column('ipHash'), filter.ipHash);
    if (filter.formId) {
      // The form is a relation (join table): the storage key starts with the form id.
      query = query.andWhere(column('storageKey'), 'like', `${filter.formId}/%`);
    }
    const [row] = await query.sum({ bytes: column('size') }).count({ files: 'id' });
    return { bytes: Number(row?.bytes ?? 0), files: Number(row?.files ?? 0) };
  }

  /** 429 UPLOAD_QUOTA when one more upload of `size` bytes would pass a limit (per IP, per form, in all). */
  async function checkQuota(formId: number, ipHash: string, size: number) {
    const { uploadQuota: quota, orphanHours } = settings();
    const refused = (scope: string) => {
      strapi.log.warn(`[forms] upload refused on form ${formId}: unused uploads ${scope} at their limit`);
      return refuse(429, 'UPLOAD_QUOTA', 'Too many files uploaded. Please send the form, or try again later.', { retryAfter: orphanHours * 3600 });
    };
    const byIp = await unusedUploads({ ipHash });
    if (byIp.bytes + size > quota.ipBytes || byIp.files + 1 > quota.ipFiles) throw refused('per IP');
    if ((await unusedUploads({ formId })).bytes + size > quota.formBytes) throw refused('per form');
    if ((await unusedUploads({})).bytes + size > quota.totalBytes) throw refused('in all');
  }

  return {
    storage: store,

    /**
     * Stores one upload for `field` (a file field of the published form):
     * type read from the content and checked against the field, size
     * against the field and the server limit.
     */
    async upload(form: FormRow, resolved: ResolvedForm, field: { path: string; accept: string[]; maxFileSize?: number }, upload: UploadedFile, ipHash: string) {
      const config = settings();
      try {
        const limit = Math.min(field.maxFileSize ?? config.maxFileBytes, config.maxFileBytes);
        if (upload.size > limit) {
          const error = submissionError(resolved, field.path, 'fileSize', { limit });
          throw refuse(413, 'FILE_TOO_LARGE', error.message, { errors: [{ ...error, path: [field.path] }] });
        }
        if (upload.size === 0) throw refuse(400, 'FILE_TYPE', 'The file is empty', { errors: [{ path: [field.path], message: 'The file is empty.', name: 'ValidationError' }] });
        await checkQuota(form.id, ipHash, upload.size);
        const bytes = await readFile(upload.filepath);
        const detected = sniff(bytes, safeFileName(upload.originalFilename ?? 'file'));
        // Stored (and downloaded) with the extension of the type found; a name saying another type, or one that runs, is refused.
        const name = detected.refused ? null : storedFileName(upload.originalFilename ?? 'file', detected.mime);
        if (detected.refused || !name || !accepts(field.accept, detected.mime)) {
          const error = submissionError(resolved, field.path, 'fileType', { types: field.accept.join(', ') });
          strapi.log.info(`[forms] upload refused on form ${form.id} (${detected.refused ?? (name ? detected.mime : 'extension')})`);
          throw refuse(400, 'FILE_TYPE', error.message, { errors: [{ ...error, path: [field.path] }] });
        }
        const ref = fileRef();
        const storageKey = `${form.id}/${ref}`;
        await store().put(storageKey, bytes, detected.mime);
        await files().create({
          data: {
            ref,
            form: form.id,
            field: field.path,
            name,
            mime: detected.mime,
            size: bytes.length,
            sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
            storageKey,
            ipHash,
          },
        });
        return { ref, name, size: bytes.length, type: detected.mime };
      } finally {
        await rm(upload.filepath, { force: true }).catch(() => undefined);
      }
    },

    /**
     * The files a submission names: each reference must be an unused upload
     * of this form, for this field, of an accepted type and size; all
     * together within the per-submission limit. Errors as field errors.
     */
    async check(form: FormRow, resolved: ResolvedForm, uses: FileUse[]): Promise<{ rows: FileRow[]; errors: FieldError[] }> {
      const refs = uses.flatMap((use) => use.refs);
      if (!refs.length) return { rows: [], errors: [] };
      const found = (await files().findMany({ where: { ref: { $in: refs }, form: { id: form.id }, submission: { id: { $null: true } } } })) as FileRow[];
      const byRef = new Map(found.map((row) => [row.ref, row]));
      const errors: FieldError[] = [];
      const rows: FileRow[] = [];
      const seen = new Set<string>();
      for (const use of uses) {
        for (const ref of use.refs) {
          const row = byRef.get(ref);
          if (!row || seen.has(ref) || row.field !== use.field) {
            errors.push({ ...submissionError(resolved, use.field, 'file'), path: use.path.split('.') });
            break;
          }
          if (!accepts(use.accept, row.mime)) {
            errors.push({ ...submissionError(resolved, use.field, 'fileType', { types: use.accept.join(', ') }), path: use.path.split('.') });
            break;
          }
          if (use.maxFileSize && row.size > use.maxFileSize) {
            errors.push({ ...submissionError(resolved, use.field, 'fileSize', { limit: use.maxFileSize }), path: use.path.split('.') });
            break;
          }
          seen.add(ref);
          rows.push(row);
        }
      }
      const total = rows.reduce((sum, row) => sum + row.size, 0);
      if (!errors.length && total > settings().maxSubmissionBytes) {
        const first = uses[0];
        errors.push({ ...submissionError(resolved, first.field, 'fileSize', { limit: settings().maxSubmissionBytes }), path: first.path.split('.') });
      }
      return { rows, errors };
    },

    /** Links the uploads to their submission (one by one: the query engine's updateMany does not set relations). */
    async attach(rows: FileRow[], submissionId: number) {
      const attachedAt = new Date();
      for (const row of rows) await files().update({ where: { id: row.id }, data: { submission: submissionId, attachedAt } });
    },

    /** Marks files attached before `attachedAt` existed (once, at boot): the quotas count only unused uploads. */
    async backfillAttached() {
      let marked = 0;
      for (let round = 0; round < 1000; round++) {
        const rows = await files().findMany({ where: { attachedAt: { $null: true }, submission: { id: { $notNull: true } } }, select: ['id'], limit: 500 });
        if (!rows.length) break;
        const attachedAt = new Date();
        await files().updateMany({ where: { id: { $in: rows.map((row: { id: number }) => row.id) } }, data: { attachedAt } });
        marked += rows.length;
      }
      return marked;
    },

    async forSubmission(submissionId: number): Promise<FileRow[]> {
      return files().findMany({ where: { submission: { id: submissionId } }, orderBy: { id: 'asc' } });
    },

    async byRef(ref: string) {
      if (!/^[A-Za-z0-9_-]{32}$/.test(ref)) return null;
      return files().findOne({ where: { ref }, populate: { form: { select: ['id'] }, submission: { select: ['id', 'documentId'] } } });
    },

    async deleteWhere(where: Record<string, unknown>) {
      return removeRows(await files().findMany({ where, limit: 100_000 }));
    },

    /** Uploads no submission used within `orphanHours`, batch after batch until none is left. */
    async purgeOrphans(now = Date.now(), batch = 500) {
      const cutoff = new Date(now - settings().orphanHours * 3600_000);
      let removed = 0;
      // Bounded: each round deletes its rows (even when the bytes could not be), so it ends.
      for (let round = 0; round < 10_000; round++) {
        const rows = (await files().findMany({ where: { submission: { id: { $null: true } }, createdAt: { $lt: cutoff } }, orderBy: { id: 'asc' }, limit: batch })) as FileRow[];
        if (!rows.length) break;
        removed += await removeRows(rows);
        if (rows.length < batch) break;
      }
      if (removed) strapi.log.info(`[forms] ${removed} unused upload(s) purged`);
      return removed;
    },
  };
};
