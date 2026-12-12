import { corsOrigins } from '../src/utils/cors';
import { mediaOrigins } from '../src/utils/upload';

export default ({ env }) => {
  // Media come from the bucket's public URL with S3 storage (UPLOADS_PUBLIC_URL),
  // which the admin panel's CSP must allow besides Strapi's defaults.
  const media = ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', ...mediaOrigins(process.env)];
  return [
    // First, so it times every request and sees the final status.
    'global::metrics',
    // strapi::logger without secrets: sensitive query parameters redacted.
    'global::request-logger',
    'strapi::errors',
    {
      name: 'strapi::security',
      config: {
        contentSecurityPolicy: {
          useDefaults: true,
          directives: {
            'connect-src': ["'self'", 'https:'],
            'img-src': media,
            'media-src': media,
            upgradeInsecureRequests: null,
          },
        },
      },
    },
    // Only the site and the origins in CORS_ORIGINS, with credentials (src/utils/cors.ts).
    { name: 'strapi::cors', config: { origin: corsOrigins(process.env), credentials: true } },
    'strapi::poweredBy',
    'strapi::query',
    // POST /api/contact: a 16 KB body at most, refused before it is parsed.
    'global::contact-body-limit',
    // The form builder's public POSTs: JSON and file size limits (src/plugins/forms).
    'global::forms-body-limit',
    // Any other Content API body: 256 KB declared at most (API_MAX_BODY_KB).
    { name: 'global::api-body-limit', config: { maxBytes: env.int('API_MAX_BODY_KB', 256) * 1024 } },
    {
      name: 'strapi::body',
      config: {
        // The admin's JSON (the form builder's definitions reach 1 MB); the
        // Content API is held to less above. Forms and text bodies are small.
        jsonLimit: '1mb',
        formLimit: '256kb',
        textLimit: '256kb',
        // Media Library uploads: UPLOAD_MAX_FILE_MB per file (200, formidable's
        // own default), a bounded number of files and fields per request.
        formidable: {
          maxFileSize: env.int('UPLOAD_MAX_FILE_MB', 200) * 1024 * 1024,
          maxFiles: 50,
          maxFields: 200,
          maxFieldsSize: 2 * 1024 * 1024,
        },
      },
    },
    'strapi::session',
    'strapi::favicon',
    'strapi::public',
  ];
};
