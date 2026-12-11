/**
 * Admin routes (`/forms/*`, admin JWT). Each route's policy checks the RBAC
 * action (../routes.ts); here every route that names a form or a
 * submission also checks the form's own role restriction (`allowedRoles`;
 * super admins see everything): a form the user may not see answers 404.
 *
 * Reads of submissions, exports and file downloads are written to the audit
 * log (personal data).
 */
import { errors } from '@strapi/utils';

import { validateDefinition } from '@cms/forms';

import { ACTIONS, FILE_UID, FORM_UID, SUBMISSION_UID } from '../../shared/constants';
import { availability, canSeeForm, SUPER_ADMIN } from '../rules';
import { adminLabel, adminUser, audit, can, getService, settings, visibleForm, withRefusals, type Ctx } from '../utils';
import { bulkSchema, parse, updateSchema } from '../services/inbox';

/** 400 unless the admin user exists and may see the form (assignment only to people with access). */
async function checkAssignee(id: number | null | undefined, form: { allowedRoles?: number[] | null }) {
  if (!id) return;
  const assignee = await strapi.db.query('admin::user').findOne({ where: { id }, populate: ['roles'] });
  if (!assignee || !canSeeForm(assignee, form)) {
    throw new errors.ValidationError('This person cannot see this form', { errors: [{ path: ['assignee'], message: 'Cannot see this form', name: 'ValidationError' }] });
  }
}

async function visibleSubmission(ctx: Ctx) {
  const row = await getService('inbox').find(String(ctx.params.id));
  if (!row?.form || !canSeeForm(adminUser(ctx), row.form)) throw new errors.NotFoundError('Submission not found');
  return row;
}

const forms = () => getService('forms');

export default {
  async list(ctx: Ctx) {
    const user = adminUser(ctx);
    const rows = (await forms().list()).filter((form: { allowedRoles?: number[] }) => canSeeForm(user, form));
    // The newest accepted submission of each form (one indexed query per form).
    const last = await Promise.all(
      rows.map((form: { id: number }) =>
        strapi.db.query(SUBMISSION_UID).findOne({ where: { form: { id: form.id }, submissionStatus: { $ne: 'spam' } }, select: ['createdAt'], orderBy: { createdAt: 'desc' } }),
      ),
    );
    ctx.body = {
      data: rows.map((form: Record<string, any>, index: number) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
        id: form.id,
        documentId: form.documentId,
        name: form.name,
        slug: form.slug,
        title: form.title ?? null,
        opensAt: form.opensAt ?? null,
        closesAt: form.closesAt ?? null,
        lastSubmissionAt: last[index]?.createdAt ?? null,
        formStatus: form.formStatus,
        access: form.access,
        version: form.version,
        hasChanges: Boolean(form.hasChanges),
        availability: availability(form as never),
        submissionCount: form.submissionCount ?? 0,
        maxSubmissions: form.maxSubmissions ?? null,
        updatedAt: form.updatedAt,
      })),
    };
  },

  async get(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    ctx.body = { data: forms().toAdmin(form, can(ctx, ACTIONS.manage)) };
  },

  async create(ctx: Ctx) {
    const form = await forms().create(ctx.request.body, ctx.state.user);
    audit('create', FORM_UID, form.id, form.name);
    ctx.status = 201;
    ctx.body = { data: forms().toAdmin(form, true) };
  },

  update: withRefusals(async (ctx: Ctx) => {
    const form = await visibleForm(ctx, ctx.params.id);
    const updated = await forms().update(form, ctx.request.body);
    audit('update', FORM_UID, form.id, updated.name, Object.keys(ctx.request.body ?? {}).filter((key) => key !== 'expectedUpdatedAt'));
    ctx.body = { data: forms().toAdmin(updated, true) };
  }),

  /** What the admin pages need to know about the site: its URL (share links, embeds) and the optional features. */
  async config(ctx: Ctx) {
    const contact = strapi.config.get('contact') as { turnstileSecret?: string } | undefined;
    ctx.body = {
      data: {
        siteUrl: settings().clientUrl ?? null,
        auth: Boolean(strapi.plugin('users-permissions')),
        turnstile: Boolean(contact?.turnstileSecret),
      },
    };
  },

  /** Admin roles, for a form's "allowed roles". */
  async roles(ctx: Ctx) {
    const roles = await strapi.db.query('admin::role').findMany({ select: ['id', 'name', 'code', 'description'], orderBy: { name: 'asc' } });
    ctx.body = { data: roles.map((role: { id: number; name: string; code: string }) => ({ id: role.id, name: role.name, code: role.code, superAdmin: role.code === SUPER_ADMIN })) };
  },

  /** Active admin users who can read this form's submissions: who submissions can be assigned to and notifications sent to. */
  async assignees(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const permissions = await strapi.db.query('admin::permission').findMany({ where: { action: ACTIONS.read }, populate: { role: { select: ['id'] } } });
    const reading = new Set(permissions.map((permission: { role?: { id: number } | null }) => permission.role?.id).filter(Boolean));
    const users = await strapi.db.query('admin::user').findMany({
      where: { isActive: true, blocked: false },
      select: ['id', 'firstname', 'lastname', 'email'],
      populate: { roles: { select: ['id', 'code'] } },
      limit: 1000,
    });
    ctx.body = {
      data: users
        .filter((user: { roles?: Array<{ id: number; code: string }> }) => {
          const roles = user.roles ?? [];
          const superAdmin = roles.some((role) => role.code === SUPER_ADMIN);
          return superAdmin || (roles.some((role) => reading.has(role.id)) && canSeeForm(user as never, form));
        })
        .map((user: { id: number; firstname?: string; lastname?: string; email: string }) => ({
          id: user.id,
          name: [user.firstname, user.lastname].filter(Boolean).join(' ') || user.email,
          email: user.email,
        })),
    };
  },

  /** Checks a definition without saving it: errors and warnings with JSON pointers. */
  async validate(ctx: Ctx) {
    ctx.body = { data: validateDefinition(ctx.request.body?.definition) };
  },

  async publish(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const result = await forms().publish(form, ctx.state.user);
    audit('publish', FORM_UID, form.id, form.name);
    ctx.body = { data: { ...forms().toAdmin(result.form, true), newVersion: result.created } };
  },

  async duplicate(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const copy = await forms().duplicate(form);
    audit('create', FORM_UID, copy.id, copy.name);
    ctx.status = 201;
    ctx.body = { data: forms().toAdmin(copy, true) };
  },

  async remove(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    await forms().delete(form);
    audit('delete', FORM_UID, form.id, form.name);
    ctx.status = 204;
  },

  async versions(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    ctx.body = { data: await forms().versions(form) };
  },

  async version(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const definition = await forms().version(form, Number(ctx.params.version));
    if (!definition) throw new errors.NotFoundError('Version not found');
    ctx.body = { data: { version: Number(ctx.params.version), definition } };
  },

  async stats(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    ctx.body = { data: await getService('stats').stats(form, Number(ctx.query.days) || 30) };
  },

  async submissions(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const query = getService('inbox').parseListQuery(ctx.query ?? {});
    ctx.body = await getService('inbox').list(form, query, adminUser(ctx).id);
  },

  async exportSubmissions(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const format = ctx.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const query = getService('inbox').parseListQuery({ ...(ctx.query ?? {}), format: undefined, page: undefined, pageSize: undefined });
    const { stream } = await getService('inbox').export(form, query, adminUser(ctx).id, format);
    audit('export', SUBMISSION_UID, form.id, `${form.name} (${format})`);
    const day = new Date().toISOString().slice(0, 10);
    ctx.set('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    ctx.set('Content-Disposition', `attachment; filename="${form.slug}-${day}.${format}"`);
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = stream;
  },

  async deliveries(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const page = Math.max(1, Number(ctx.query.page) || 1);
    ctx.body = await getService('webhooks').list(form.id, page, 50);
  },

  async retryDelivery(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const row = await getService('webhooks').retry(form.id, Number(ctx.params.deliveryId));
    if (!row) throw new errors.NotFoundError('Delivery not found, or already delivered');
    ctx.body = { data: row };
  },

  async bulk(ctx: Ctx) {
    const form = await visibleForm(ctx, ctx.params.id);
    const input = parse(bulkSchema, ctx.request.body);
    const needed = input.action === 'delete' ? ACTIONS.delete : ACTIONS.update;
    if (!can(ctx, needed)) throw new errors.ForbiddenError('You may not do this');
    if (input.action === 'assign') await checkAssignee(input.assignee, form);
    const count = await getService('inbox').bulk(form, input);
    audit(input.action === 'delete' ? 'delete' : 'update', SUBMISSION_UID, form.id, `${count} submission(s): ${input.action}`);
    ctx.body = { data: { count } };
  },

  async submission(ctx: Ctx) {
    const row = await visibleSubmission(ctx);
    const data = await getService('inbox').detail(row);
    // Opening a new submission marks it read (not for spam).
    if (row.submissionStatus === 'new' && can(ctx, ACTIONS.update)) {
      await getService('inbox').update(row, { submissionStatus: 'read' }, adminLabel(ctx.state.user));
      data.submissionStatus = 'read';
    }
    audit('read', SUBMISSION_UID, row.documentId, row.form.name);
    ctx.body = { data };
  },

  async updateSubmission(ctx: Ctx) {
    const row = await visibleSubmission(ctx);
    const input = parse(updateSchema, ctx.request.body);
    await checkAssignee(input.assignee, row.form);
    const changed = await getService('inbox').update(row, input, adminLabel(ctx.state.user));
    audit('update', SUBMISSION_UID, row.documentId, row.form.name, changed);
    ctx.body = { data: await getService('inbox').detail(await getService('inbox').find(row.documentId)) };
  },

  async deleteSubmission(ctx: Ctx) {
    const row = await visibleSubmission(ctx);
    await getService('inbox').deleteRows(row.form.id, [row.id]);
    audit('delete', SUBMISSION_UID, row.documentId, row.form.name);
    ctx.status = 204;
  },

  /** Streams a file of a submission the admin may read; never inline (no HTML or script runs from it). */
  async download(ctx: Ctx) {
    const file = await getService('files').byRef(String(ctx.params.ref));
    if (!file?.form) throw new errors.NotFoundError('File not found');
    const form = await getService('forms').get(file.form.id);
    if (!form || !canSeeForm(adminUser(ctx), form)) throw new errors.NotFoundError('File not found');
    const stream = await getService('files').storage().get(file.storageKey);
    audit('download', FILE_UID, file.ref, file.name);
    ctx.set('Content-Type', file.mime);
    ctx.set('Content-Length', String(file.size));
    ctx.set('Content-Disposition', `attachment; filename="${file.name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    ctx.set('X-Content-Type-Options', 'nosniff');
    ctx.set('Content-Security-Policy', "default-src 'none'; sandbox");
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = stream;
  },
};
