import { mediaOrigins } from '../src/utils/upload';

export default ({ env }) => {
  // Media come from the bucket's public URL on the platform (UPLOADS_PUBLIC_URL),
  // which the admin panel's CSP must allow besides Strapi's defaults.
  const media = ["'self'", 'data:', 'blob:', 'market-assets.strapi.io', ...mediaOrigins(process.env)];
  return [
    // First, so it times every request and sees the final status.
    'global::metrics',
    'strapi::logger',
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
    'strapi::cors',
    'strapi::poweredBy',
    'strapi::query',
    // POST /api/contact: a 16 KB body at most, refused before it is parsed.
    'global::contact-body-limit',
    // The form builder's public POSTs: JSON and file size limits (src/plugins/forms).
    'global::forms-body-limit',
    'strapi::body',
    'strapi::session',
    'strapi::favicon',
    'strapi::public',
  ];
};
