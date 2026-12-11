/**
 * The plugin's settings from the environment. Pure (no relative imports):
 * unit tested in config.test.ts. Nothing here is required: a fresh install
 * (and the platform without the form-files bucket) boots with local storage.
 */
import path from 'node:path';

type Env = Record<string, string | undefined>;

export interface S3Storage {
  kind: 's3';
  bucket: string;
  region: string;
  endpoint?: string;
  forcePathStyle: boolean;
  credentials?: { accessKeyId: string; secretAccessKey: string; sessionToken?: string };
}

export interface LocalStorage {
  kind: 'local';
  dir: string;
}

export interface FormsConfig {
  /** Where uploaded files go: S3_BUCKET_FORM_FILES (private bucket), else a local directory. */
  storage: S3Storage | LocalStorage;
  /** Largest file accepted (a field's own maxFileSize may be lower). FORMS_MAX_FILE_MB, default 10. */
  maxFileBytes: number;
  /** Largest JSON body of a submission (before parsing). FORMS_MAX_BODY_KB, default 256. */
  maxBodyBytes: number;
  /** All the files of one submission together. FORMS_MAX_SUBMISSION_FILES_MB, default 25. */
  maxSubmissionBytes: number;
  /** Days submissions are kept unless the form says otherwise; 0 keeps them. FORMS_RETENTION_DAYS, default 365. */
  retentionDays: number;
  /** Unused uploads are deleted after this many hours (24). */
  orphanHours: number;
  rateLimit: {
    /** Submissions per IP and form in the window (database, every replica). FORMS_RATE_LIMIT_IP_MAX, default 10. */
    ip: { max: number; window: number };
    /** Any request per IP (memory, this replica): uploads, submissions, starts. FORMS_RATE_LIMIT_ATTEMPTS_MAX, default 60. */
    attempts: { max: number; window: number };
  };
  webhooks: {
    /** One call's time limit. FORMS_WEBHOOK_TIMEOUT_MS, default 10000. */
    timeoutMs: number;
    /** Attempts before a delivery is marked failed (8: about 4 h with the backoff). */
    maxAttempts: number;
  };
  /** The admin's URL base, for the links in staff emails (PUBLIC_URL). */
  publicUrl?: string;
  /** The site's URL, for the links in confirmation emails (CLIENT_URL). */
  clientUrl?: string;
}

function nonNegativeInt(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${key} must be a whole number (got "${raw}")`);
  return value;
}

const MB = 1024 * 1024;

export function formsConfig(env: Env, appDir = process.cwd()): FormsConfig {
  const bucket = env.S3_BUCKET_FORM_FILES?.trim();
  const storage: FormsConfig['storage'] = bucket
    ? {
        kind: 's3',
        bucket,
        region: env.AWS_REGION || 'us-east-1',
        endpoint: env.AWS_ENDPOINT_URL || undefined,
        forcePathStyle: env.AWS_S3_FORCE_PATH_STYLE !== 'false',
        // None: the SDK's default chain (instance role, web identity).
        credentials:
          env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY
            ? { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY, sessionToken: env.AWS_SESSION_TOKEN || undefined }
            : undefined,
      }
    : { kind: 'local', dir: path.resolve(appDir, env.FORMS_FILES_DIR?.trim() || '.tmp/form-files') };
  const maxFileBytes = Math.max(1, nonNegativeInt(env, 'FORMS_MAX_FILE_MB', 10)) * MB;
  return {
    storage,
    maxFileBytes,
    maxBodyBytes: Math.max(1, nonNegativeInt(env, 'FORMS_MAX_BODY_KB', 256)) * 1024,
    maxSubmissionBytes: Math.max(maxFileBytes, nonNegativeInt(env, 'FORMS_MAX_SUBMISSION_FILES_MB', 25) * MB),
    retentionDays: nonNegativeInt(env, 'FORMS_RETENTION_DAYS', 365),
    orphanHours: 24,
    rateLimit: {
      ip: { max: nonNegativeInt(env, 'FORMS_RATE_LIMIT_IP_MAX', 10), window: nonNegativeInt(env, 'FORMS_RATE_LIMIT_IP_WINDOW', 600) },
      attempts: { max: nonNegativeInt(env, 'FORMS_RATE_LIMIT_ATTEMPTS_MAX', 60), window: 600 },
    },
    webhooks: { timeoutMs: nonNegativeInt(env, 'FORMS_WEBHOOK_TIMEOUT_MS', 10_000) || 10_000, maxAttempts: 8 },
    publicUrl: env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, '') : undefined,
    clientUrl: env.CLIENT_URL ? env.CLIENT_URL.replace(/\/+$/, '') : undefined,
  };
}
