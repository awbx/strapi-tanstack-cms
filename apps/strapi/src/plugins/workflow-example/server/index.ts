/**
 * The example request approval workflow. Loaded only when
 * WORKFLOW_EXAMPLE_FEATURES.enabled (@cms/shared; config/plugins.ts), and in
 * integration tests and `pnpm cms-types` (config/env/test/plugins.ts), so the
 * generated types always include its routes.
 */
import bootstrap from './bootstrap';
import { registerComponents } from './components';
import contentTypes, { COMMENT_UID, EQUIPMENT_UID, LOCATION_UID, REQUEST_UID, SITE_UID } from './content-types';
import admin from './controllers/admin';
import catalog from './controllers/catalog';
import requests from './controllers/requests';
import routes from './routes';
import events from './services/events';
import privacy from './services/privacy';
import requestService from './services/requests';
import { getService } from './utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export default {
  register({ strapi }: { strapi: Strapi }) {
    registerComponents(strapi);
    // Only the plugin's own routes expose these: no GraphQL queries or mutations.
    const graphql = strapi.plugin('graphql')?.service('extension');
    for (const uid of [SITE_UID, LOCATION_UID, EQUIPMENT_UID, REQUEST_UID, COMMENT_UID]) graphql?.shadowCRUD(uid).disable();
  },
  bootstrap,
  destroy() {
    getService('events')?.destroy();
  },
  config: {
    default: { pollInterval: 3000, heartbeatInterval: 25000, seed: true },
    validator(config: { pollInterval: unknown; heartbeatInterval: unknown }) {
      for (const key of ['pollInterval', 'heartbeatInterval'] as const) {
        if (typeof config[key] !== 'number' || (config[key] as number) < 100) {
          throw new Error(`[workflow-example] ${key} must be a number of milliseconds (>= 100)`);
        }
      }
    },
  },
  contentTypes,
  controllers: { admin, catalog, requests },
  services: { requests: requestService, events, privacy },
  routes,
};
