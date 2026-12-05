// import type { Core } from '@strapi/strapi';
import { bootstrap } from './bootstrap';
import { registerE2ERoutes } from './e2e';

export default {
  register(/* { strapi }: { strapi: Core.Strapi } */) {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async bootstrap({ strapi }: { strapi: any }) {
    // Only with E2E_ROUTES=true outside production (apps/e2e).
    registerE2ERoutes(strapi);
    await bootstrap();
  },
};
