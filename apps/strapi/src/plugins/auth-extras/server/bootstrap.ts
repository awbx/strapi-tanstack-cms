import { routeActions } from './register';
import { PERMISSION_UID, ROLE_UID, getConfig, getService } from './utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

const titleCase = (key: string) => key.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (c) => c.toUpperCase());

/**
 * Code-defined roles (`@cms/shared/auth-access`) become users-permissions
 * roles so the admin panel shows them. A new role starts with the
 * `authenticated` role's permissions (e.g. `/users/me`); later edits in the
 * admin are kept, but the name and description follow the code.
 */
async function syncRoles(strapi: Strapi) {
  const access = getConfig().accessControl;
  if (!access) return;
  const roles = strapi.db.query(ROLE_UID);
  const permissions = strapi.db.query(PERMISSION_UID);
  const authenticated = await roles.findOne({ where: { type: 'authenticated' }, populate: ['permissions'] });

  for (const type of Object.keys(access.roles)) {
    const name = titleCase(type);
    const description = 'Defined in code (@cms/shared/auth-access). Name and description are overwritten at boot.';
    const existing = await roles.findOne({ where: { type } });
    if (existing) {
      if (existing.name !== name || existing.description !== description) {
        await roles.update({ where: { id: existing.id }, data: { name, description } });
      }
      continue;
    }
    const role = await roles.create({ data: { type, name, description } });
    for (const permission of authenticated?.permissions ?? []) {
      await permissions.create({ data: { action: permission.action, role: role.id } });
    }
    strapi.log.info(`[auth-extras] created role "${type}"`);
  }
}

/** Grants this plugin's route actions: send/verify to everyone, link/identities to signed-in roles. */
async function grantRouteActions(strapi: Strapi) {
  const actions = routeActions(getConfig());
  const roles = await strapi.db.query(ROLE_UID).findMany({ populate: ['permissions'] });
  for (const role of roles) {
    const wanted = role.type === 'public' ? actions.public : actions.signedIn;
    const have = new Set((role.permissions ?? []).map((p: { action: string }) => p.action));
    for (const action of wanted) {
      if (!have.has(action)) {
        await strapi.db.query(PERMISSION_UID).create({ data: { action, role: role.id } });
      }
    }
  }
}

export default async ({ strapi }: { strapi: Strapi }) => {
  await getService('oauth').syncSettings();
  await syncRoles(strapi);
  await grantRouteActions(strapi);
};
