import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mediaOrigins, uploadConfig, uploadSecurity } from './upload.ts';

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
  it('keeps the local provider without a bucket, with the type allow list', () => {
    const { config } = uploadConfig({});
    assert.equal('provider' in config, false);
    assert.deepEqual(config.security, uploadSecurity({}));
  });

  it('stores in the bucket, served from the public URL, with no ACL', () => {
    const { config } = uploadConfig(s3) as { config: any };
    assert.equal(config.provider, 'aws-s3');
    assert.deepEqual(config.security, uploadSecurity(s3));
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

describe('uploadSecurity (security audit M2)', () => {
  const { allowedTypes, deniedTypes } = uploadSecurity({});
  const allowed = (mime: string) =>
    allowedTypes.some((pattern) => pattern === mime) && !deniedTypes.includes(mime);

  it('takes raster images, video, audio and office documents', () => {
    for (const mime of ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'video/mp4', 'video/webm', 'audio/mpeg', 'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']) {
      assert.ok(allowed(mime), mime);
    }
  });

  it('refuses what a browser runs as a page or script on the site\'s origin', () => {
    for (const mime of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml', 'application/xml', 'text/javascript',
      'application/javascript', 'application/x-msdownload', 'text/plain', 'application/zip']) {
      assert.ok(!allowed(mime), mime);
    }
    assert.ok(deniedTypes.includes('image/svg+xml'));
    assert.ok(deniedTypes.includes('text/html'));
  });

  it('takes SVG only when UPLOAD_ALLOW_SVG=true (uploads served from another host or with a sandbox CSP)', () => {
    const svg = uploadSecurity({ UPLOAD_ALLOW_SVG: 'true' });
    assert.ok(svg.allowedTypes.includes('image/svg+xml'));
    assert.ok(!svg.deniedTypes.includes('image/svg+xml'));
    assert.ok(svg.deniedTypes.includes('text/html'));
  });
});

describe('mediaOrigins', () => {
  it('is the public URL origin, or nothing', () => {
    assert.deepEqual(mediaOrigins(s3), ['https://example.com']);
    assert.deepEqual(mediaOrigins({}), []);
    assert.deepEqual(mediaOrigins({ UPLOADS_PUBLIC_URL: 'not a url' }), []);
  });
});
