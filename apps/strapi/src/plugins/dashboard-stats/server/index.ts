import { createCache } from './cache';
import stats from './controllers/stats';
import { installDefaultLayout } from './layout';
import routes from './routes';
import statsService, { DEFAULT_SITE_ROUTES } from './services/stats';
import type { Strapi } from './sql';

export default {
  bootstrap({ strapi }: { strapi: Strapi }) {
    installDefaultLayout(strapi);
  },
  config: {
    default: {
      /** How long computed stats are reused (ms). 0 turns the cache off. */
      cacheTtl: 45_000,
      /**
       * Paths the site serves, for the broken-navigation check: exact paths,
       * `/prefix/*`, and `:article`, `:event`, `:page` for an entry's slug.
       */
      siteRoutes: DEFAULT_SITE_ROUTES,
    },
    validator(config: { cacheTtl?: unknown; siteRoutes?: unknown }) {
      if (typeof config.cacheTtl !== 'number' || config.cacheTtl < 0) throw new Error('dashboard-stats: cacheTtl must be a number of milliseconds');
      if (!Array.isArray(config.siteRoutes) || config.siteRoutes.some((r) => typeof r !== 'string' || !r.startsWith('/'))) {
        throw new Error('dashboard-stats: siteRoutes must be paths starting with /');
      }
    },
  },
  controllers: { stats },
  services: { stats: statsService, cache: () => createCache() },
  routes,
};
