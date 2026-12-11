import { factories } from '@strapi/strapi';

import { redirectTable } from '../../../utils/redirects';

const UID = 'api::redirect.redirect';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

export default factories.createCoreController(UID, ({ strapi }) => ({
  /**
   * GET /api/redirects/table: the enabled rules, `{ from, to, type }` only
   * (no notes), for the site's server, which caches it and applies it to
   * requests (apps/client/src/lib/redirects).
   */
  async table(ctx: Ctx) {
    ctx.set('Cache-Control', 'no-store');
    ctx.body = { data: await redirectTable(strapi) };
  },
}));
