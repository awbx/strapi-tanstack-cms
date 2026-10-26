/**
 * Where the Media Library stores files.
 *
 * On the platform the environment's bucket is in RustFS (its Secret `s3`: short-lived
 * STS credentials, S3_BUCKET_UPLOADS) and browsers read objects through the
 * site's own host (UPLOADS_PUBLIC_URL, e.g. https://example.com/uploads),
 * which the platform serves from the public-read bucket. Without a bucket
 * (docker compose, local development) Strapi keeps its local provider.
 */
type Env = Record<string, string | undefined>;

export function uploadConfig(env: Env) {
  const bucket = env.S3_BUCKET_UPLOADS;
  if (!bucket) return undefined;
  const baseUrl = env.UPLOADS_PUBLIC_URL?.replace(/\/+$/, '');
  if (!baseUrl) {
    // Without it the provider would hand browsers the in-cluster S3 endpoint.
    throw new Error('S3_BUCKET_UPLOADS is set but UPLOADS_PUBLIC_URL is not');
  }
  return {
    config: {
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
