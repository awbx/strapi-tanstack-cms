import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mediaOrigins, uploadConfig } from './upload.ts';

const s3 = {
  S3_BUCKET_UPLOADS: 'cms-production.uploads',
  UPLOADS_PUBLIC_URL: 'https://example.com/uploads/',
  AWS_ACCESS_KEY_ID: 'id',
  AWS_SECRET_ACCESS_KEY: 'secret',
  AWS_SESSION_TOKEN: 'token',
  AWS_ENDPOINT_URL: 'http://rustfs-svc.global-rustfs.svc.cluster.local:9000',
  AWS_REGION: 'us-east-1',
  AWS_S3_FORCE_PATH_STYLE: 'true',
};

describe('uploadConfig', () => {
  it('keeps the local provider without a bucket', () => {
    assert.equal(uploadConfig({}), undefined);
  });

  it('stores in the bucket, served from the public URL, with no ACL', () => {
    const { config } = uploadConfig(s3)!;
    assert.equal(config.provider, 'aws-s3');
    assert.equal(config.providerOptions.baseUrl, 'https://example.com/uploads');
    const o = config.providerOptions.s3Options;
    assert.deepEqual(o.credentials, { accessKeyId: 'id', secretAccessKey: 'secret', sessionToken: 'token' });
    assert.equal(o.endpoint, s3.AWS_ENDPOINT_URL);
    assert.equal(o.forcePathStyle, true);
    assert.equal(o.params.Bucket, 'cms-production.uploads');
    // Present and undefined: the provider would otherwise send public-read.
    assert.ok('ACL' in o.params && o.params.ACL === undefined);
  });

  it('refuses a bucket without a public URL', () => {
    assert.throws(() => uploadConfig({ ...s3, UPLOADS_PUBLIC_URL: '' }), /UPLOADS_PUBLIC_URL/);
  });
});

describe('mediaOrigins', () => {
  it('is the public URL origin, or nothing', () => {
    assert.deepEqual(mediaOrigins(s3), ['https://example.com']);
    assert.deepEqual(mediaOrigins({}), []);
    assert.deepEqual(mediaOrigins({ UPLOADS_PUBLIC_URL: 'not a url' }), []);
  });
});
