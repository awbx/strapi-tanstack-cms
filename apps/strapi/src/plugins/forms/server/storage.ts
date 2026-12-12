/**
 * Where form files are kept: never in the Media Library, never public.
 *
 * - S3 (S3_BUCKET_FORM_FILES): a private bucket (e.g. `form-files`, never
 *   served publicly), same AWS_* credentials as the uploads bucket.
 * - Local disk (FORMS_FILES_DIR, default `.tmp/form-files`): development,
 *   docker compose (a named volume).
 *
 * Read back only by the admin download route, which checks permissions.
 */
import { createReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';

import type { FormsConfig } from './config';

export interface FileStorage {
  kind: 'local' | 's3';
  put(key: string, body: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
}

/** Keys are ours (`<form id>/<ref>`), but never let one leave the directory. */
const KEY = /^[0-9]+\/[A-Za-z0-9_-]{32}$/;
const checkKey = (key: string) => {
  if (!KEY.test(key)) throw new Error(`[forms] invalid storage key "${key}"`);
  return key;
};

export function localStorage(dir: string): FileStorage {
  const full = (key: string) => path.join(dir, checkKey(key));
  return {
    kind: 'local',
    async put(key, body) {
      const file = full(key);
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(file, body, { mode: 0o600, flag: 'wx' });
    },
    async get(key) {
      return createReadStream(full(key));
    },
    async delete(key) {
      await rm(full(key), { force: true });
    },
  };
}

export function s3Storage(config: Extract<FormsConfig['storage'], { kind: 's3' }>): FileStorage {
  // Loaded on first use: no AWS SDK in memory where the bucket is not used.
  let client: unknown;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sdk = () => require('@aws-sdk/client-s3') as typeof import('@aws-sdk/client-s3');
  const s3 = () => {
    if (!client) {
      const { S3Client } = sdk();
      client = new S3Client({ region: config.region, endpoint: config.endpoint, forcePathStyle: config.forcePathStyle, credentials: config.credentials });
    }
    return client as import('@aws-sdk/client-s3').S3Client;
  };
  return {
    kind: 's3',
    async put(key, body, mime) {
      const { PutObjectCommand } = sdk();
      await s3().send(new PutObjectCommand({ Bucket: config.bucket, Key: checkKey(key), Body: body, ContentType: mime, ContentLength: body.length }));
    },
    async get(key) {
      const { GetObjectCommand } = sdk();
      const result = await s3().send(new GetObjectCommand({ Bucket: config.bucket, Key: checkKey(key) }));
      return result.Body as Readable;
    },
    async delete(key) {
      const { DeleteObjectCommand } = sdk();
      await s3().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: checkKey(key) }));
    },
  };
}

export const createStorage = (config: FormsConfig): FileStorage =>
  config.storage.kind === 's3' ? s3Storage(config.storage) : localStorage(config.storage.dir);
