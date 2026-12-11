/**
 * `GET /api/redirects/table`: the enabled redirects, compact (`from`, `to`,
 * `type`), read by the site's server (apps/client/src/lib/redirects). Public
 * (`auth: false`): every rule can be seen by requesting its path anyway, and
 * the editors' notes and disabled rules are left out. Nothing in Settings >
 * Roles opens or closes it.
 */
export default {
  type: 'content-api',
  routes: [
    {
      method: 'GET',
      path: '/redirects/table',
      handler: 'redirect.table',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
