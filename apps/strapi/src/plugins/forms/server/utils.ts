/**
 * Small helpers shared by the plugin's services and controllers.
 */
import { errors } from '@strapi/utils';

import { PLUGIN_ID } from '../shared/constants';
import type { FormsConfig } from './config';
import { canSeeForm, type AdminUser, type FormRow } from './rules';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ctx = any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getService = (name: string): any => strapi.plugin(PLUGIN_ID).service(name);

export const settings = (): FormsConfig => strapi.config.get(`plugin::${PLUGIN_ID}`) as FormsConfig;

/** The contact form's settings, shared: IP hash key, minimum fill time, Turnstile. */
export const contactSettings = () =>
  strapi.config.get('contact') as { ipSalt: string; minFillMs: number; turnstileSecret?: string; publicUrl?: string };

/**
 * A refusal Strapi would not pass on as is: 409 (its error classes stop at
 * 400/401/403/404/413/429), and 401/403, which its route authorization
 * turns into a bare "Unauthorized"/"Forbidden" without the details when
 * thrown by a controller. `withRefusals` writes them in Strapi's error format.
 */
export class Refusal extends Error {
  constructor(readonly status: 401 | 403 | 409, readonly errorName: string, message: string, readonly details: Record<string, unknown>) {
    super(message);
    this.name = errorName;
  }
}

/** Wraps a controller so a `Refusal` is answered with its status, code and details. */
export const withRefusals =
  (handler: (ctx: Ctx) => Promise<void>) =>
  async (ctx: Ctx) => {
    try {
      await handler(ctx);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      ctx.status = error.status;
      ctx.body = { data: null, error: { status: error.status, name: error.errorName, message: error.message, details: error.details } };
    }
  };

/** A refused request with a machine-readable code (`error.details.code`). */
export function refuse(status: 400 | 401 | 403 | 404 | 409 | 413 | 429, code: string, message: string, extra: Record<string, unknown> = {}) {
  const details = { code, ...extra };
  switch (status) {
    case 401:
      return new Refusal(401, 'UnauthorizedError', message, details);
    case 403:
      return new Refusal(403, 'ForbiddenError', message, details);
    case 404:
      return new errors.NotFoundError(message, details);
    case 409:
      return new Refusal(409, 'ConflictError', message, details);
    case 413:
      return new errors.PayloadTooLargeError(message, details);
    case 429:
      return new errors.RateLimitError(message, details);
    default:
      return new errors.ValidationError(message, details);
  }
}

/** The signed-in site user of a public route (`auth: false`): from the Bearer token, if any and valid. */
export async function siteUser(ctx: Ctx): Promise<{ id: number; email?: string } | null> {
  if (ctx.state.user && ctx.state.auth?.strategy?.name !== 'admin') return ctx.state.user;
  const usersPermissions = strapi.plugin('users-permissions');
  if (!usersPermissions || !ctx.request.header.authorization) return null;
  try {
    const token = await usersPermissions.service('jwt').getToken(ctx);
    if (!token?.id) return null;
    const user = await usersPermissions.service('user').fetchAuthenticatedUser(token.id);
    if (!user || user.blocked) return null;
    return user;
  } catch {
    return null;
  }
}

/** Whether the admin user's role grants `action` (super admins have them all). */
export const can = (ctx: Ctx, action: string): boolean => Boolean(ctx.state.userAbility?.can(action));

/** The admin user of an admin route, with role ids and codes. */
export const adminUser = (ctx: Ctx): AdminUser => ctx.state.user;

/** The form, if this admin user may see it (per-form roles); else 404 (as if it did not exist). */
export async function visibleForm(ctx: Ctx, id: unknown): Promise<FormRow> {
  const form = await getService('forms').get(id);
  if (!form || !canSeeForm(adminUser(ctx), form)) throw new errors.NotFoundError('Form not found');
  return form;
}

/** The audit log's actor of jobs (no request): the scheduled actions. */
export const SYSTEM_ACTOR = { type: 'system', id: null, label: 'system', ip: null } as const;

/**
 * Records a read, export or download of private data, or a change of a form,
 * in the audit log (when the plugin is there). The actor is the request's
 * (admin user) unless `actor` is given (`SYSTEM_ACTOR` for jobs).
 */
export function audit(
  action: 'read' | 'export' | 'download' | 'create' | 'update' | 'delete' | 'publish',
  contentType: string,
  entryId: unknown,
  label?: string | null,
  changedFields?: string[],
  actor?: typeof SYSTEM_ACTOR,
) {
  const recorder = strapi.plugin('audit-log')?.service('recorder');
  if (!recorder) return;
  void recorder.record({ action, actor: actor ?? recorder.actor(), contentType, entryId, label: label ?? null, changedFields: changedFields ?? null });
}

/** "Ada Admin (ada@example.com)". */
export function adminLabel(user: { firstname?: string | null; lastname?: string | null; email?: string | null } | null | undefined): string {
  if (!user) return 'unknown admin';
  const name = [user.firstname, user.lastname].filter(Boolean).join(' ');
  return name && user.email ? `${name} (${user.email})` : name || user.email || 'unknown admin';
}

/** The client's page cache: forms are rendered by the site (README "Caching"). */
export function purgeSite(action: string) {
  void Promise.resolve(strapi.eventHub?.emit?.('cms.revalidate', { uid: 'plugin::forms.form', action })).catch(() => undefined);
}

/** The column of an attribute in its table, from Strapi's metadata. */
export function columnOf(uid: string, attribute: string): { table: string; column: string } {
  const meta = strapi.db.metadata.get(uid);
  return { table: meta.tableName, column: (meta.attributes[attribute] as { columnName?: string } | undefined)?.columnName ?? attribute };
}

/** Today in UTC, YYYY-MM-DD. */
export const utcDay = (at = new Date()) => at.toISOString().slice(0, 10);
