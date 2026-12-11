import { ADMIN_ACTIONS, PERMISSION_UID, PLUGIN, ROLE_UID, getConfig, getService } from './utils';
import { contentApiActions } from './routes';
import { seed } from './seed';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

/** Settings > Administration panel > Roles: "Workflow example" with Read and Review. */
async function registerAdminActions(strapi: Strapi) {
  await strapi.service('admin::permission').actionProvider.registerMany([
    { section: 'plugins', displayName: 'Read requests', uid: 'read', pluginName: PLUGIN },
    { section: 'plugins', displayName: 'Review requests (transitions, comments)', uid: 'review', pluginName: PLUGIN },
  ]);
}

/**
 * Editors get both actions once, the first time the plugin boots (Super Admin
 * has every action anyway). Not on later boots: a role edited in the admin
 * keeps its edits. Runs after every bootstrap: on a new database the admin
 * creates its default roles after the plugins bootstrap.
 */
async function grantEditors(strapi: Strapi) {
  const store = strapi.store({ type: 'plugin', name: PLUGIN });
  if (await store.get({ key: 'editor-granted' })) return;
  const editor = await strapi.db.query('admin::role').findOne({ where: { code: 'strapi-editor' } });
  if (editor) {
    const existing = await strapi.db.query('admin::permission').findMany({
      where: { role: editor.id, action: { $in: Object.values(ADMIN_ACTIONS) } },
    });
    const have = new Set(existing.map((p: { action: string }) => p.action));
    const missing = Object.values(ADMIN_ACTIONS).filter((action) => !have.has(action));
    if (missing.length) {
      await strapi.service('admin::role').addPermissions(editor.id, missing.map((action) => ({ action, subject: null, properties: {}, conditions: [] })));
    }
  }
  await store.set({ key: 'editor-granted', value: true });
}

/** Content API actions for every signed-in role (the controllers scope to the user's requests). */
async function grantRouteActions(strapi: Strapi) {
  const roles = await strapi.db.query(ROLE_UID).findMany({ populate: ['permissions'] });
  for (const role of roles) {
    if (role.type === 'public') continue;
    const have = new Set((role.permissions ?? []).map((p: { action: string }) => p.action));
    for (const action of contentApiActions) {
      if (!have.has(action)) await strapi.db.query(PERMISSION_UID).create({ data: { action, role: role.id } });
    }
  }
}

/**
 * E2E only (E2E_ROUTES=true, never in production): a staff transition without
 * an admin session, for apps/e2e.
 *   POST /api/e2e/workflow-example/requests/:documentId/transition { to, note? }
 */
function registerE2ERoutes(strapi: Strapi) {
  if (process.env.E2E_ROUTES !== 'true' || process.env.NODE_ENV === 'production') return;
  strapi.server.routes({
    type: 'content-api',
    routes: [
      {
        method: 'POST',
        path: '/e2e/workflow-example/requests/:documentId/transition',
        config: { auth: false },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        handler: async (ctx: any) => {
          const { to, note } = ctx.request.body ?? {};
          const admin = await strapi.db.query('admin::user').findOne({ select: ['id'], orderBy: { id: 'asc' } });
          const row = await getService('requests').findForStaff(ctx.params.documentId);
          const updated = await getService('requests').transition(row, to, 'staff', { note, adminId: admin?.id });
          ctx.body = { data: { documentId: updated.documentId, status: updated.requestStatus } };
        },
      },
    ],
  });
  strapi.log.info('[e2e] mounted POST /api/e2e/workflow-example/requests/:documentId/transition');
}

export default async ({ strapi }: { strapi: Strapi }) => {
  await registerAdminActions(strapi);
  strapi.hook('strapi::app.afterBootstrap').register(() => grantEditors(strapi));
  await grantRouteActions(strapi);
  if (getConfig().seed) await seed(strapi);
  registerE2ERoutes(strapi);
};
