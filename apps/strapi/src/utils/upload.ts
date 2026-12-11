/**
 * Where the Media Library stores files.
 *
 * On the platform the project's `uploads` bucket comes with the platform's bucket
 * Secret (`uses: buckets`: S3_BUCKET_UPLOADS and short-lived AWS_*
 * credentials) and browsers read objects through the site's own host
 * (UPLOADS_PUBLIC_URL, e.g. https://cms.example.com/uploads), which the
 * platform serves from the public-read bucket. Without a bucket
 * (docker compose, local development) Strapi keeps its local provider.
 */
type Env = Record<string, string | undefined>;

/*
 * What the Media Library accepts (security audit M2), checked by Strapi on
 * the file's content, extension and declared type (plugin.upload.security,
 * @strapi/upload's mime-validation). Uploads are served from the site's own
 * origin (compose: /strapi/uploads; the platform: the bucket behind
 * <site>/uploads): a file a browser runs as a page or script there (HTML,
 * SVG, XML, JavaScript) would run with the site's cookies. Raster images,
 * video, audio, PDF and office documents only. SVG is an opt-in,
 * UPLOAD_ALLOW_SVG=true, for a deployment whose uploads come from a separate
 * cookieless host or carry a sandbox CSP (deploy/nginx does).
 *
 * The seed (src/bootstrap.ts) calls the upload service directly and keeps
 * its SVG illustrations; this checks what editors and the API upload.
 */
const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/tiff',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'application/pdf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
];

/** Refused even if a pattern above matched (by content, extension or declared type). */
const DENIED_TYPES = [
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'text/xml',
  'application/xml',
  'text/javascript',
  'application/javascript',
  'application/ecmascript',
  'application/x-javascript',
  'application/x-shockwave-flash',
  'application/x-msdownload',
  'application/x-sh',
];

export function uploadSecurity(env: Env): { allowedTypes: string[]; deniedTypes: string[] } {
  const svg = env.UPLOAD_ALLOW_SVG?.trim().toLowerCase() === 'true';
  return {
    allowedTypes: svg ? [...ALLOWED_TYPES, 'image/svg+xml'] : [...ALLOWED_TYPES],
    deniedTypes: svg ? DENIED_TYPES.filter((type) => type !== 'image/svg+xml') : [...DENIED_TYPES],
  };
}

export function uploadConfig(env: Env) {
  const security = uploadSecurity(env);
  const bucket = env.S3_BUCKET_UPLOADS;
  if (!bucket) return { config: { security } };
  const baseUrl = env.UPLOADS_PUBLIC_URL?.replace(/\/+$/, '');
  if (!baseUrl) {
    // Without it the provider would hand browsers the in-cluster S3 endpoint.
    throw new Error('S3_BUCKET_UPLOADS is set but UPLOADS_PUBLIC_URL is not');
  }
  return {
    config: {
      security,
      provider: 'aws-s3',
      providerOptions: {
        baseUrl,
        s3Options: {
          credentials: {
            accessKeyId: env.AWS_ACCESS_KEY_ID,
            secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
            sessionToken: env.AWS_SESSION_TOKEN || undefined,
          },
          region: env.AWS_REGION || 'us-east-1',
          endpoint: env.AWS_ENDPOINT_URL,
          forcePathStyle: env.AWS_S3_FORCE_PATH_STYLE !== 'false',
          // No ACL header: the bucket's policy makes objects readable, and
          // RustFS does not need (or keep) per-object ACLs. Present but
          // undefined, or the provider sends public-read.
          params: { Bucket: bucket, ACL: undefined },
        },
      },
      actionOptions: { upload: {}, uploadStream: {}, delete: {} },
    },
  };
}

/** The origins the admin panel loads media from, for its Content-Security-Policy. */
export function mediaOrigins(env: Env): string[] {
  const url = env.UPLOADS_PUBLIC_URL;
  if (!url) return [];
  try {
    return [new URL(url).origin];
  } catch {
    return [];
  }
}
