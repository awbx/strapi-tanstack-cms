/**
 * Form files: uploaded before the submission (POST /api/forms/:slug/files
 * answers a reference), checked and attached when the submission is stored,
 * read back by staff only (admin download route). Never in the Media
 * Library; bytes in the private storage (../storage.ts).
 *
 * Unattached uploads are purged after 24 hours (cron), and a submission's
 * files go with it (deletion, retention, GDPR erasure).
 */
import crypto from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';

import { submissionError, type FieldError, type FileUse, type ResolvedForm } from '@cms/forms';

import { FILE_UID } from '../../shared/constants';
import type { FormsConfig } from '../config';
import { fileRef, type FormRow } from '../rules';
import { accepts, safeFileName, sniff } from '../sniff';
import { createStorage, type FileStorage } from '../storage';
import { refuse, settings, type Strapi } from '../utils';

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
        const bytes = await readFile(upload.filepath);
        const name = safeFileName(upload.originalFilename ?? 'file');
        const detected = sniff(bytes, name);
        if (detected.refused || !accepts(field.accept, detected.mime)) {
          const error = submissionError(resolved, field.path, 'fileType', { types: field.accept.join(', ') });
          strapi.log.info(`[forms] upload refused on form ${form.id} (${detected.refused ?? detected.mime})`);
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
      for (const row of rows) await files().update({ where: { id: row.id }, data: { submission: submissionId } });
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

    /** Uploads no submission used within `orphanHours`. */
    async purgeOrphans(now = Date.now()) {
      const cutoff = new Date(now - settings().orphanHours * 3600_000);
      const rows = (await files().findMany({ where: { submission: { id: { $null: true } }, createdAt: { $lt: cutoff } }, limit: 5000 })) as FileRow[];
      const removed = await removeRows(rows);
      if (removed) strapi.log.info(`[forms] ${removed} unused upload(s) purged`);
      return removed;
    },
  };
};
