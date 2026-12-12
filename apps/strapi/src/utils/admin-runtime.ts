/**
 * The admin panel's runtime routes (src/utils/admin-runtime-config.ts):
 *
 *   GET /admin/runtime-config   which switchable plugins this server loaded (public)
 *   GET /admin                  redirects to `admin/` (relative)
 *
 * The admin is built without its URL (src/admin/vite.config.ts): its page
 * loads `./cms-admin-boot.js`, relative to the page, so the panel works at
 * the root of a host and under a prefix (/strapi behind deploy/nginx) alike.
 * `/admin` without the slash would resolve it outside the admin, hence the
 * redirect; a relative Location keeps whatever prefix the proxy added.
 */
import { ADMIN_RUNTIME_CONFIG_PATH, adminRuntimeConfig, adminSlashLocation } from './admin-runtime-config';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

export function registerAdminRuntimeRoutes(strapi: Strapi) {
  const adminPath: string = strapi.config.get('admin.path') || '/admin';
  strapi.server.routes([
    {
      method: 'GET',
      path: ADMIN_RUNTIME_CONFIG_PATH,
      handler: (ctx: Ctx) => {
        ctx.set('Cache-Control', 'no-store');
        ctx.body = adminRuntimeConfig(Object.keys(strapi.plugins ?? {}));
      },
      config: { auth: false },
    },
    {
      method: 'GET',
      path: adminPath,
      handler: (ctx: Ctx) => {
        // Exactly `/admin` (the admin's own route also matches it).
        if (ctx.path !== adminPath) return;
        ctx.status = 302;
        ctx.set('Location', adminSlashLocation(adminPath, ctx.search ?? ''));
        ctx.set('Cache-Control', 'no-store');
        ctx.body = '';
      },
      config: { auth: false },
    },
  ]);
}
