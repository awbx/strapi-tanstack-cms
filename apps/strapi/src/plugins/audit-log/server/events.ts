/**
 * What the Document Service does not see, from Strapi's event hub:
 *
 * - media files (the upload plugin writes them with the query engine):
 *   `media.create`, `media.update.audit` (with the file before, so the
 *   changed fields), `media.delete`;
 * - admin sign-ins: `admin.auth.success`, `admin.auth.error` (only for an
 *   existing admin account, as Strapi's own audit log does: a failure for an
 *   unknown email is anyone's guess), `admin.logout`;
 * - admin accounts and roles: `admin-user.create|update|delete`,
 *   `admin-user.password.update`, `role.create|update|delete`.
 *
 * Strapi 5.66 emits these in CE (its Enterprise audit log subscribes to the
 * same events).
 */
import { adminLabel, type Actor } from './recorder';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Payload = any;

const FILE = 'plugin::upload.file';
const ADMIN_USER = 'admin::user';
const ROLE = 'admin::role';

/** Media fields compared on update (as in Strapi's `toAuditedFile`). */
const MEDIA_FIELDS = ['name', 'alternativeText', 'caption', 'focalPoint', 'mime', 'size'];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function mediaChanges({ file, previous, replaced }: { file?: Payload; previous?: Payload; replaced?: unknown }): string[] {
  if (!file || !previous) return [];
  const changed = MEDIA_FIELDS.filter((field) => !same(file[field], previous[field]));
  if (!same(file.folder?.id, previous.folder?.id)) changed.push('folder');
  if (replaced) changed.push('file');
  return [...new Set(changed)];
}

export function registerEventAudit(strapi: Strapi) {
  const recorder = () => strapi.plugin('audit-log').service('recorder');

  const on = (event: string, handler: (payload: Payload) => Promise<void> | void) => {
    strapi.eventHub.on(event, async (payload: Payload) => {
      try {
        await handler(payload ?? {});
      } catch (error) {
        strapi.log.warn(`[audit-log] ${event} not recorded: ${(error as Error).message}`);
      }
    });
  };

  /** Records with the current request's actor (or another one, e.g. the admin signing in). */
  const record = async (uid: string, entry: { action: string; entryId?: unknown; label?: unknown; changedFields?: string[] | null; actor?: Actor }) => {
    const rec = recorder();
    const actor: Actor = entry.actor ?? rec.actor();
    if (!rec.shouldRecord(uid, actor)) return;
    await rec.record({ ...entry, actor, contentType: uid });
  };

  /** The admin of a sign-in event, with the request's IP. */
  const signedIn = (user: Payload): Actor => {
    const ip = strapi.requestContext?.get?.()?.request?.ip ?? null;
    return { type: 'admin', id: user?.id != null ? String(user.id) : null, label: adminLabel(user), ip };
  };

  // Media library
  on('media.create', ({ media }) => record(FILE, { action: 'create', entryId: media?.id, label: media?.name }));
  on('media.update.audit', (payload) => record(FILE, { action: 'update', entryId: payload.file?.id, label: payload.file?.name, changedFields: mediaChanges(payload) }));
  on('media.delete', ({ media }) => record(FILE, { action: 'delete', entryId: media?.id, label: media?.name }));

  // Admin sign-ins
  on('admin.auth.success', ({ user, provider }) => record(ADMIN_USER, { action: 'login', entryId: user?.id, label: provider ? `via ${provider}` : null, actor: signedIn(user) }));
  on('admin.auth.error', async ({ user, provider, reason }) => {
    if (!user?.id) return;
    // The event carries the id and email only: the name too, as on the other rows.
    const account = (await strapi.db.query(ADMIN_USER).findOne({ where: { id: user.id }, select: ['id', 'firstname', 'lastname', 'email'] })) ?? user;
    await record(ADMIN_USER, { action: 'login-failed', entryId: user.id, label: [reason, provider && `via ${provider}`].filter(Boolean).join(' ') || null, actor: signedIn(account) });
  });
  on('admin.logout', ({ user }) => record(ADMIN_USER, { action: 'logout', entryId: user?.id, actor: signedIn(user) }));

  // Admin accounts: the label is the account's email (staff, not site visitors).
  on('admin-user.create', ({ userId, email }) => record(ADMIN_USER, { action: 'create', entryId: userId, label: email }));
  on('admin-user.update', ({ userId, email, changes }) => record(ADMIN_USER, { action: 'update', entryId: userId, label: email, changedFields: Object.keys(changes ?? {}) }));
  on('admin-user.password.update', ({ userId, email }) => record(ADMIN_USER, { action: 'update', entryId: userId, label: email, changedFields: ['password'] }));
  on('admin-user.delete', ({ userId, email }) => record(ADMIN_USER, { action: 'delete', entryId: userId, label: email }));

  // Admin roles
  for (const action of ['create', 'update', 'delete'] as const) {
    on(`role.${action}`, ({ role }) => record(ROLE, { action, entryId: role?.id, label: role?.name }));
  }
}
