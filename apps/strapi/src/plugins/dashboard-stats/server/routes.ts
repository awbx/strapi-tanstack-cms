/**
 * Admin routes (`/dashboard-stats/...`, admin JWT). Each handler checks the
 * admin's permissions on the underlying content itself.
 */
import { STATS_WIDGETS } from '../shared/widgets';

export default {
  admin: {
    type: 'admin',
    routes: STATS_WIDGETS.map(({ id }) => ({
      method: 'GET',
      path: `/${id}`,
      handler: `stats.${id}`,
      config: { policies: ['admin::isAuthenticatedAdmin'] },
    })),
  },
};
