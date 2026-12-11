/**
 * Redirects are managed in the admin (Content Manager). The one Content API
 * write is `POST /api/redirects`, for bulk imports with an API token that has
 * Redirect > create (README "Redirects", scripts/redirects-import.mjs); no
 * role is granted it, and there is no find, update or delete (the site reads
 * routes/table.ts). GraphQL is off for the type (src/index.ts).
 */
import { factories } from '@strapi/strapi';

export default factories.createCoreRouter('api::redirect.redirect', { only: ['create'] });
