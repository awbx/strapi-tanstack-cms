/**
 * The site's routes (`/api/forms/*`, `auth: false`: anyone may call them,
 * the access mode of each form decides; a signed-in visitor's Bearer token
 * is read when present). packages/forms/SPEC.md §11.
 *
 * - Not published, unknown, or unlisted without the right token: 404 (an
 *   unlisted form's existence is not revealed).
 * - `signed-in` forms without a valid site session: 401 AUTH_REQUIRED.
 * - Every request counts against a per-IP attempt limit (this replica).
 * - Uploads need the ticket POST .../start answers (signed: this form, this
 *   visitor's IP, `orphanHours`): 403 START_REQUIRED without one.
 * - Unlisted and signed-in forms are answered `Cache-Control: private,
 *   no-store` (never in a shared or page cache).
 */
import { rm } from 'node:fs/promises';

import { errors } from '@strapi/utils';
import type { z } from 'zod';
import {
  formFileUploadSchema,
  formOptionsQuerySchema,
  formQuerySchema,
  formSlugSchema,
  formStartRequestSchema,
  formSubmissionRequestSchema,
} from '@cms/strapi-schemas/forms';
import { fileFields, listFields, resolveForm } from '@cms/forms';

import { createAttemptLimiter, hashIp, validationErrors, type Limit } from '../../../../utils/contact';
import { availability, deriveKey, signStartToken, tokenMatches, verifyStartToken, type FormRow } from '../rules';
import { contactSettings, getService, refuse, settings, siteUser, withRefusals, type Ctx } from '../utils';

let limiter: ReturnType<typeof createAttemptLimiter> | undefined;
let limiterConfig: Limit | undefined;

function checkAttempts(ctx: Ctx) {
  const limit = settings().rateLimit.attempts;
  if (!limiter || limiterConfig !== limit) {
    limiter = createAttemptLimiter(limit);
    limiterConfig = limit;
  }
  const wait = limiter.hit(hashIp(ctx.request.ip, contactSettings().ipSalt));
  if (wait > 0) {
    ctx.set('Retry-After', String(wait));
    throw refuse(429, 'RATE_LIMITED', 'Too many requests. Please try again later.', { retryAfter: wait });
  }
}

const notFound = () => refuse(404, 'NOT_FOUND', 'Form not found');

const ipHashOf = (ctx: Ctx) => hashIp(ctx.request.ip, contactSettings().ipSalt);
/** The key of upload tickets, derived from the server's secret (CONTACT_IP_SALT or APP_KEYS): the same on every replica. */
const ticketKey = () => deriveKey(contactSettings().ipSalt, 'forms-upload-ticket');

/** The form at `:slug` if this visitor may see it. */
async function formFor(ctx: Ctx, token: string | undefined): Promise<{ form: FormRow; user: { id: number; email?: string } | null }> {
  const slug = formSlugSchema.safeParse(ctx.params.slug);
  if (!slug.success) throw notFound();
  const form: FormRow | null = await getService('forms').findBySlug(slug.data);
  if (!form || form.formStatus === 'draft' || !form.version) throw notFound();
  if (form.access === 'unlisted' && !tokenMatches(form.accessToken, token)) throw notFound();
  const user = await siteUser(ctx);
  if (form.access === 'signed-in' && !user) throw refuse(401, 'AUTH_REQUIRED', 'Sign in to open this form');
  if (form.access !== 'public') ctx.set('Cache-Control', 'private, no-store');
  return { form, user };
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input ?? {});
  if (!parsed.success) throw new errors.ValidationError('Please check the form', { code: 'VALIDATION', errors: validationErrors(parsed.error.issues) });
  return parsed.data;
}

const open = (form: FormRow) => {
  const state = availability(form);
  if (state !== 'open') throw state === 'full' ? refuse(409, 'FULL', 'This form has reached its maximum number of submissions') : refuse(403, state.toUpperCase(), 'This form does not take answers now');
};

/** POST .../files: checks and stores one upload (the temporary file is removed by the caller). */
async function receive(ctx: Ctx) {
  checkAttempts(ctx);
  const body = parse(formFileUploadSchema, { ...(ctx.request.body ?? {}), file: undefined });
  const { form } = await formFor(ctx, body.token);
  open(form);
  const ipHash = ipHashOf(ctx);
  if (!verifyStartToken(ticketKey(), body.uploadToken, form.id, ipHash)) {
    throw refuse(403, 'START_REQUIRED', 'Start the form again to upload files', {});
  }
  const definition = await getService('forms').published(form);
  const resolved = resolveForm(definition, typeof ctx.query.locale === 'string' ? ctx.query.locale : undefined);
  const field = fileFields(resolved).find((candidate) => candidate.path === body.field);
  if (!field) throw new errors.ValidationError('Not a file field of this form', { code: 'VALIDATION', errors: [{ path: ['field'], message: 'Not a file field of this form', name: 'ValidationError' }] });
  const file = ctx.request.files?.file;
  const upload = Array.isArray(file) ? file[0] : file;
  if (!upload?.filepath) throw new errors.ValidationError('Send one file as `file`', { code: 'VALIDATION', errors: [{ path: ['file'], message: 'Send one file', name: 'ValidationError' }] });
  const ext = field.schema['x-cms'] ?? {};
  const accept = (ext.accept as string[] | undefined) ?? (field.schema.items as { 'x-cms'?: { accept?: string[] } } | undefined)?.['x-cms']?.accept ?? [];
  const data = await getService('files').upload(
    form,
    resolved,
    { path: field.path, accept, maxFileSize: ext.maxFileSize as number | undefined },
    upload,
    ipHash,
  );
  ctx.status = 201;
  ctx.body = { data };
}

export default {
  /** Public forms (the site's sitemap): never unlisted or signed-in ones. */
  list: withRefusals(async (ctx: Ctx) => {
    checkAttempts(ctx);
    ctx.body = { data: await getService('forms').publicList() };
  }),

  find: withRefusals(async (ctx: Ctx) => {
    checkAttempts(ctx);
    const query = parse(formQuerySchema, ctx.query);
    const { form } = await formFor(ctx, query.token);
    const data = await getService('forms').publicForm(form, query.locale);
    if (!data) throw notFound();
    ctx.body = { data };
  }),

  options: withRefusals(async (ctx: Ctx) => {
    checkAttempts(ctx);
    const query = parse(formOptionsQuerySchema, ctx.query);
    const { form } = await formFor(ctx, query.token);
    const definition = await getService('forms').published(form);
    const resolved = resolveForm(definition, query.locale);
    const field = listFields(resolved).find((candidate) => candidate.path === ctx.params.field && candidate.type === 'collection');
    const source = field?.schema['x-cms']?.source;
    if (!field || !source) throw refuse(404, 'NOT_FOUND', 'No such field');
    ctx.body = { data: await getService('options').list(source, resolved.locale, query.q) };
  }),

  upload: withRefusals(async (ctx: Ctx) => {
    try {
      await receive(ctx);
    } finally {
      // The parsed upload's temporary files, whatever happened (refused before reading, or stored).
      for (const file of Object.values(ctx.request.files ?? {}).flat() as Array<{ filepath?: string }>) {
        if (file?.filepath) await rm(file.filepath, { force: true }).catch(() => undefined);
      }
    }
  }),

  start: withRefusals(async (ctx: Ctx) => {
    checkAttempts(ctx);
    const body = parse(formStartRequestSchema, ctx.request.body);
    const { form } = await formFor(ctx, body.token);
    if (availability(form) !== 'open') {
      ctx.body = { data: { ok: true } };
      return;
    }
    await getService('submissions').start(form);
    const expiresAt = Date.now() + settings().orphanHours * 3600_000;
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { data: { ok: true, uploadToken: signStartToken(ticketKey(), form.id, ipHashOf(ctx), expiresAt), uploadTokenExpiresAt: new Date(Math.floor(expiresAt / 1000) * 1000).toISOString() } };
  }),

  submit: withRefusals(async (ctx: Ctx) => {
    checkAttempts(ctx);
    const input = parse(formSubmissionRequestSchema, ctx.request.body);
    const { form, user } = await formFor(ctx, input.token);
    try {
      const data = await getService('submissions').submit(form, input, {
        ip: ctx.request.ip,
        userAgent: String(ctx.request.get('user-agent') ?? ''),
        user,
      });
      ctx.status = 201;
      ctx.body = { data };
    } catch (error) {
      const retry = (error as { details?: { retryAfter?: number } }).details?.retryAfter;
      if (retry) ctx.set('Retry-After', String(retry));
      throw error;
    }
  }),
};
