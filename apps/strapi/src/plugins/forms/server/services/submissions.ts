/**
 * POST /api/forms/:slug/submissions, the steps in order:
 *
 * 1. The form is published, open, and the visitor may use it (controller).
 * 2. Answers validated against the published version with @cms/forms
 *    (conditional required, hidden answers dropped, calculations recomputed,
 *    unknown fields refused): 400 with field errors.
 * 3. Files (unused uploads of this form and field, types, sizes) and
 *    collection answers (published entries of the allowed source).
 * 4. Turnstile when configured; per-IP limit per form (database, every
 *    replica): 429.
 * 5. Spam signals of the contact form (honeypot, fill time): stored as
 *    `spam`, never notified, answered like any other.
 * 6. Duplicate control (one per user or per email): 409. Checked first,
 *    then enforced by the database: the submission's `dedupeKey` is unique,
 *    so two requests at once cannot both be stored (the loser gets 409 and
 *    its place back).
 * 7. Capacity: one atomic conditional UPDATE reserves a place
 *    (`submission_count < max_submissions`), so two replicas cannot both
 *    take the last one: 409 FULL.
 * 8. Stored (passwords hashed), files attached; then, after the answer and
 *    never failing it, staff notifications, the confirmation email and the
 *    webhooks (queued, retried).
 */
import crypto from 'node:crypto';

import type { FormSubmissionRequest } from '@cms/strapi-schemas/forms';
import { resolveForm, searchText, submissionError, validateSubmission, type FieldError, type ResolvedForm } from '@cms/forms';

import { FORM_UID, SUBMISSION_UID } from '../../shared/constants';
import { hashIp, retryAfterSeconds, spamReason, verifyTurnstile } from '../../../../utils/contact';
import { errorText } from '../../../../utils/redact';
import { availability, submitterEmail, successAction, type FormRow } from '../rules';
import { columnOf, contactSettings, getService, purgeSite, refuse, settings, type Strapi } from '../utils';
import { isUniqueViolation } from './throttle';

export interface SubmitContext {
  ip?: string;
  userAgent?: string;
  user: { id: number; email?: string } | null;
}

/** `scrypt$<salt>$<hash>` (base64url): password answers are never stored as typed. */
export function hashPassword(value: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(value, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

function setPath(data: Record<string, unknown>, path: string, value: unknown) {
  const keys = path.split('.');
  let at: Record<string, unknown> | unknown[] = data;
  for (const key of keys.slice(0, -1)) {
    const next = (at as Record<string, unknown>)[key];
    if (!next || typeof next !== 'object') return;
    at = next as Record<string, unknown>;
  }
  (at as Record<string, unknown>)[keys[keys.length - 1]] = value;
}

const invalid = (fieldErrors: FieldError[], message = 'Please check the form') =>
  refuse(400, 'VALIDATION', message, { errors: fieldErrors.map(({ path, message: text, name }) => ({ path, message: text, name })) });

export default ({ strapi }: { strapi: Strapi }) => {
  const submissions = () => strapi.db.query(SUBMISSION_UID);

  /** Takes one place if there is room (atomic); false when the form is full. */
  async function reservePlace(form: FormRow): Promise<boolean> {
    const { table, column } = columnOf(FORM_UID, 'submissionCount');
    const max = columnOf(FORM_UID, 'maxSubmissions').column;
    const knex = strapi.db.connection;
    const updated = await knex(table)
      .where('id', form.id)
      .andWhere((query: { whereNull: (c: string) => { orWhere: (...args: unknown[]) => unknown } }) => query.whereNull(max).orWhere(column, '<', knex.ref(max)))
      .increment(column, 1);
    return Number(updated) > 0;
  }

  async function releasePlace(form: FormRow) {
    const { table, column } = columnOf(FORM_UID, 'submissionCount');
    await strapi.db.connection(table).where('id', form.id).andWhere(column, '>', 0).decrement(column, 1);
  }

  /** Seconds until this IP may submit this form again (0: now). */
  async function ipWait(form: FormRow, ipHash: string) {
    const limit = settings().rateLimit.ip;
    if (limit.max === 0) return 0;
    const since = new Date(Date.now() - limit.window * 1000);
    const rows = await submissions().findMany({
      select: ['createdAt'],
      where: { form: { id: form.id }, ipHash, createdAt: { $gt: since } },
      orderBy: { createdAt: 'desc' },
      limit: limit.max,
    });
    return retryAfterSeconds(rows.map((row: { createdAt: string }) => new Date(row.createdAt)), limit);
  }

  async function isDuplicate(form: FormRow, resolved: ResolvedForm, data: Record<string, unknown>, user: SubmitContext['user']) {
    if (form.duplicates === 'user') {
      if (!user) throw refuse(401, 'AUTH_REQUIRED', 'Sign in to answer this form');
      return Boolean(await submissions().findOne({ where: { form: { id: form.id }, user: { id: user.id }, submissionStatus: { $ne: 'spam' } }, select: ['id'] }));
    }
    if (form.duplicates === 'email') {
      const email = submitterEmail(resolved, data, form.duplicateField);
      if (!email) return false;
      return Boolean(await submissions().findOne({ where: { form: { id: form.id }, email, submissionStatus: { $ne: 'spam' } }, select: ['id'] }));
    }
    return false;
  }

  /** The unique key of this answer under the form's duplicate control (null: not controlled). */
  function dedupeKeyOf(form: FormRow, resolved: ResolvedForm, data: Record<string, unknown>, user: SubmitContext['user']): string | null {
    if (form.duplicates === 'user' && user) return `user:${form.id}:${user.id}`;
    if (form.duplicates === 'email') {
      const email = submitterEmail(resolved, data, form.duplicateField);
      if (email) return `email:${form.id}:${crypto.createHash('sha256').update(email).digest('base64url')}`;
    }
    return null;
  }

  const service = {
    successFor(form: FormRow, resolved: ResolvedForm, answers?: Record<string, unknown>) {
      return successAction(form.success, resolved, answers);
    },

    async submit(form: FormRow, input: FormSubmissionRequest, context: SubmitContext) {
      const definition = await getService('forms').published(form);
      if (!definition) throw refuse(404, 'NOT_FOUND', 'Form not found');
      const state = availability(form);
      if (state !== 'open') throw state === 'full' ? refuse(409, 'FULL', 'This form has reached its maximum number of submissions') : refuse(403, state.toUpperCase(), 'This form does not take answers now');
      const resolved = resolveForm(definition, input.locale);

      const result = validateSubmission(resolved, input.answers);
      if (!result.ok) throw invalid(result.errors);
      const data = result.data;

      const { rows: fileRows, errors: fileErrors } = await getService('files').check(form, resolved, result.files);
      const collectionErrors: FieldError[] = [];
      for (const use of result.collections) {
        if (!(await getService('options').has(use.source, use.value))) collectionErrors.push({ ...submissionError(resolved, use.field, 'collection'), path: use.path.split('.') });
      }
      if (fileErrors.length || collectionErrors.length) throw invalid([...fileErrors, ...collectionErrors]);

      const contact = contactSettings();
      if (contact.turnstileSecret) {
        const ok = await verifyTurnstile(contact.turnstileSecret, input.turnstileToken, context.ip, (message) => strapi.log.warn(`[forms] ${message}`));
        if (!ok) throw refuse(400, 'CAPTCHA', 'We could not verify that you are not a robot. Please try again.', { errors: [{ path: ['turnstileToken'], message: 'We could not verify that you are not a robot. Please try again.', name: 'ValidationError' }] });
      }
      const ipHash = hashIp(context.ip, contact.ipSalt);
      const wait = await ipWait(form, ipHash);
      if (wait > 0) throw refuse(429, 'RATE_LIMITED', 'Too many submissions. Please try again later.', { retryAfter: wait });

      const reason = spamReason({ website: input.website, elapsedMs: input.elapsedMs, message: '', subject: '' }, { minFillMs: contact.minFillMs, maxLinks: Number.MAX_SAFE_INTEGER });
      if (!reason && (await isDuplicate(form, resolved, data, context.user))) throw refuse(409, 'DUPLICATE', 'You already answered this form');
      if (!reason && !(await reservePlace(form))) throw refuse(409, 'FULL', 'This form has reached its maximum number of submissions');

      for (const path of result.passwords) {
        const value = path.split('.').reduce<unknown>((at, key) => (at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined), data);
        if (typeof value === 'string') setPath(data, path, hashPassword(value));
      }

      let created: { id: number; documentId: string; createdAt: string };
      try {
        created = await submissions().create({
          data: {
            form: form.id,
            version: form.version,
            answers: data,
            searchText: searchText(resolved, data).toLowerCase().slice(0, 100_000),
            submissionStatus: reason ? 'spam' : 'new',
            spamReason: reason,
            language: resolved.locale,
            sourcePage: input.sourcePage ?? null,
            user: context.user?.id ?? null,
            email: submitterEmail(resolved, data, form.duplicateField) ?? (context.user?.email ? String(context.user.email).toLowerCase() : null),
            ipHash,
            userAgent: context.userAgent?.slice(0, 300) || null,
            notes: [],
            dedupeKey: reason ? null : dedupeKeyOf(form, resolved, data, context.user),
          },
        });
      } catch (error) {
        if (!reason) await releasePlace(form);
        if (isUniqueViolation(error)) throw refuse(409, 'DUPLICATE', 'You already answered this form');
        throw error;
      }
      await getService('files').attach(fileRows, created.id);
      // The last place taken: the form's pages now say it is full.
      if (!reason && form.maxSubmissions && (form.submissionCount ?? 0) + 1 >= form.maxSubmissions) purgeSite('full');
      strapi.log.info(`[forms] submission ${created.documentId} stored for form ${form.id}${reason ? ` as spam (${reason})` : ''}`);

      if (!reason) {
        // After the answer: email and webhooks never fail or slow the submission.
        setImmediate(() => {
          void getService('notifications')
            .afterSubmit(form, resolved, { ...created, answers: data, sourcePage: input.sourcePage ?? null, files: fileRows })
            .catch((error: Error) => strapi.log.error(`[forms] after-submit of ${created.documentId} failed: ${errorText(error)}`));
        });
      }
      return { id: created.documentId, success: service.successFor(form, resolved, data) };
    },

    /** POST .../start: one more started fill today (the completion rate). */
    async start(form: FormRow) {
      await getService('stats').countStart(form.id);
    },

    /** Sets the form's count to its stored non-spam submissions (after deletions and status changes). */
    async recount(formId: number) {
      const count = await submissions().count({ where: { form: { id: formId }, submissionStatus: { $ne: 'spam' } } });
      await strapi.db.query(FORM_UID).update({ where: { id: formId }, data: { submissionCount: count } });
      return count;
    },
  };
  return service;
};
