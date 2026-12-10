// src/generated: content-type zod schemas, written by sync-tool (`pnpm cms-types`).
// src/auth: hand-written auth route schemas (auth-extras work stream).
// src/contact: the contact form route (POST /api/contact).
// src/newsletter: the newsletter routes (`@cms/strapi-schemas/newsletter`, not re-exported here).
// src/articles: related articles (GET /api/articles/:slug/related), `@cms/strapi-schemas/articles`.
// src/workflow-example: the example workflow (`@cms/strapi-schemas/workflow-example`, not re-exported here).
export * from './auth/index.js';
export * from './contact/index.js';
export * from './generated/index.js';
