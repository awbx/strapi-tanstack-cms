import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { formsConfig } from './config.ts';

describe('formsConfig', () => {
  it('defaults to local storage and the documented limits', () => {
    const config = formsConfig({}, '/app');
    assert.deepEqual(config.storage, { kind: 'local', dir: path.resolve('/app/.tmp/form-files') });
    assert.equal(config.maxFileBytes, 10 * 1024 * 1024);
    assert.equal(config.maxSubmissionBytes, 25 * 1024 * 1024);
    assert.equal(config.retentionDays, 365);
    assert.deepEqual(config.rateLimit.ip, { max: 10, window: 600 });
    assert.equal(config.orphanHours, 2);
    assert.equal(config.uploadQuota.ipBytes, 50 * 1024 * 1024);
    assert.equal(config.confirmations.requireCaptcha, true);
    assert.equal(config.webhooks.allowPrivate, false);
  });

  it('allows private webhook receivers only in development or when asked', () => {
    assert.equal(formsConfig({ NODE_ENV: 'development' }).webhooks.allowPrivate, true);
    assert.equal(formsConfig({ NODE_ENV: 'production', FORMS_WEBHOOK_ALLOW_PRIVATE: 'true' }).webhooks.allowPrivate, true);
    assert.equal(formsConfig({ NODE_ENV: 'production' }).webhooks.allowPrivate, false);
    assert.equal(formsConfig({ FORMS_CONFIRMATION_WITHOUT_CAPTCHA: 'true' }).confirmations.requireCaptcha, false);
  });

  it('uses the form-files bucket with the s3 Secret credentials', () => {
    const config = formsConfig({
      S3_BUCKET_FORM_FILES: 'form-files',
      AWS_ACCESS_KEY_ID: 'id',
      AWS_SECRET_ACCESS_KEY: 'secret',
      AWS_SESSION_TOKEN: 'session',
      AWS_ENDPOINT_URL: 'http://rustfs:9000',
      AWS_REGION: 'eu-west-3',
    });
    assert.deepEqual(config.storage, {
      kind: 's3',
      bucket: 'form-files',
      region: 'eu-west-3',
      endpoint: 'http://rustfs:9000',
      forcePathStyle: true,
      credentials: { accessKeyId: 'id', secretAccessKey: 'secret', sessionToken: 'session' },
    });
  });

  it('reads the limits and refuses nonsense', () => {
    const config = formsConfig({ FORMS_MAX_FILE_MB: '2', FORMS_MAX_SUBMISSION_FILES_MB: '1', FORMS_RETENTION_DAYS: '0', FORMS_FILES_DIR: '/data/files' });
    assert.equal(config.maxFileBytes, 2 * 1024 * 1024);
    assert.equal(config.maxSubmissionBytes, 2 * 1024 * 1024, 'never below one file');
    assert.equal(config.retentionDays, 0);
    assert.deepEqual(config.storage, { kind: 'local', dir: '/data/files' });
    assert.throws(() => formsConfig({ FORMS_MAX_FILE_MB: 'ten' }), /FORMS_MAX_FILE_MB must be a whole number/);
  });
});
