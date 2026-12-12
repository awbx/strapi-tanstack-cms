import { previewConfig } from '../src/utils/preview';

// Browser-facing admin path when a proxy serves Strapi under a prefix, e.g.
// PUBLIC_URL=http://localhost/strapi -> /strapi/admin. The auth cookies default
// to `/admin`, which the browser would never send to /strapi/admin/*.
const adminCookiePath = (publicUrl: string): string | undefined => {
  try {
    const prefix = new URL(publicUrl).pathname.replace(/\/+$/, '');
    return prefix ? `${prefix}/admin` : undefined;
  } catch {
    return undefined; // no/relative PUBLIC_URL: keep Strapi's default
  }
};

export default ({ env }) => ({
  auth: {
    secret: env('ADMIN_JWT_SECRET'),
    // Read at run time; the admin bundle computes the same path from the
    // page's URL (src/admin/runtime/build.ts), so no URL is needed at build.
    cookie: {
      path: adminCookiePath(env('PUBLIC_URL', '')),
    },
  },
  apiToken: {
    salt: env('API_TOKEN_SALT'),
  },
  // Encrypts secrets the admin stores (API token values, so they can be shown
  // again after creation). Keep it stable: a new key cannot read the old ones.
  secrets: {
    encryptionKey: env('ENCRYPTION_KEY'),
  },
  transfer: {
    token: {
      salt: env('TRANSFER_TOKEN_SALT'),
    },
  },
  // Content Manager "Open preview": the client renders the document in the
  // admin's preview pane (src/utils/preview.ts). PREVIEW_CLIENT_URL, when the
  // pane must frame another client URL than CLIENT_URL: in local dev over
  // http, the pane (localhost:1337) only gets the preview cookie from a
  // same-site client (http://localhost:3000, not http://dev.test).
  preview: previewConfig({
    clientUrl: env('PREVIEW_CLIENT_URL', env('CLIENT_URL')),
    secret: env('PREVIEW_SECRET'),
  }),
  flags: {
    nps: env.bool('FLAG_NPS', true),
    promoteEE: env.bool('FLAG_PROMOTE_EE', true),
  },
});
