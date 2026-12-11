/**
 * Personal data requests that come in by email, and the retention cron
 * (src/api/privacy, README "Personal data"):
 *
 * - `POST /admin/privacy/export` `{ email }` (super admins): the JSON export
 *   for an address, with the account it belongs to, as a download. A POST,
 *   so the address is never in a URL (proxy and access logs);
 * - `POST /admin/privacy/erase` `{ email, confirm }` (super admins, `confirm`
 *   repeating the address): erases the address everywhere, account included;
 * - cron, daily: contact messages, lead submissions and consent records past
 *   retention are deleted. Strapi only runs it with server.cron.enabled
 *   (CRON_ENABLED).
 *
 * Logs name the admin and what was done, never the address.
 */
const SERVICE = 'api::privacy.privacy';
const SUPER_ADMIN = 'strapi-super-admin';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

const fail = (ctx: Ctx, status: number, name: string, message: string) => {
  ctx.status = status;
  ctx.body = { data: null, error: { status, name, message, details: {} } };
};

async function isSuperAdmin(strapi: Strapi, ctx: Ctx) {
  const id = ctx.state.user?.id;
  if (!id) return false;
  const admin = await strapi.db.query('admin::user').findOne({ where: { id }, populate: { roles: { select: ['code'] } } });
  return Boolean(admin?.roles?.some((role: { code: string }) => role.code === SUPER_ADMIN));
}

const readEmail = (value: unknown) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && EMAIL.test(email) ? email : null;
};

export function registerPrivacyAdminRoutes(strapi: Strapi) {
  const guard = async (ctx: Ctx) => {
    if (await isSuperAdmin(strapi, ctx)) return true;
    fail(ctx, 403, 'ForbiddenError', 'Only super admins handle personal data requests');
    return false;
  };

  strapi.server.routes({
    type: 'admin',
    prefix: '/admin',
    routes: [
      {
        method: 'POST',
        path: '/privacy/export',
        config: { policies: ['admin::isAuthenticatedAdmin'] },
        handler: async (ctx: Ctx) => {
          if (!(await guard(ctx))) return;
          const email = readEmail((ctx.request.body ?? {}).email);
          if (!email) return fail(ctx, 400, 'ValidationError', 'Give the address as { "email": ... }');
          const service = strapi.service(SERVICE);
          const subject = await service.subjectFor({ email });
          const document = await service.exportFor(subject);
          const day = new Date().toISOString().slice(0, 10);
          ctx.set('Content-Disposition', `attachment; filename="personal-data-${day}.json"`);
          ctx.set('Cache-Control', 'private, no-store');
          ctx.body = document;
          strapi.log.info(`[privacy] export by admin ${ctx.state.user.id}${subject.userId ? ` (user ${subject.userId})` : ''}`);
        },
      },
      {
        method: 'POST',
        path: '/privacy/erase',
        config: { policies: ['admin::isAuthenticatedAdmin'] },
        handler: async (ctx: Ctx) => {
          if (!(await guard(ctx))) return;
          const body = ctx.request.body ?? {};
          const email = readEmail(body.email);
          if (!email) return fail(ctx, 400, 'ValidationError', 'Give the address as { "email": ... }');
          if (readEmail(body.confirm) !== email) {
            return fail(ctx, 400, 'ValidationError', 'Repeat the address in "confirm": erasure cannot be undone');
          }
          const service = strapi.service(SERVICE);
          const subject = await service.subjectFor({ email });
          const results = await service.eraseFor(subject);
          ctx.body = { data: { account: subject.userId !== null, results } };
          strapi.log.info(`[privacy] erasure by admin ${ctx.state.user.id}${subject.userId ? ` (user ${subject.userId} deleted)` : ''}: ${JSON.stringify(results)}`);
        },
      },
    ],
  });
}

/** Daily at 03:47 (server time), on every replica (deletes are idempotent). */
export function registerRetentionCron(strapi: Strapi) {
  strapi.cron.add({
    privacyRetention: {
      task: async () => {
        try {
          await strapi.service(SERVICE).purgeExpired();
        } catch (error) {
          strapi.log.error(`[privacy] retention purge failed: ${(error as Error).message}`);
        }
      },
      options: { rule: '0 47 3 * * *' },
    },
  });
}
