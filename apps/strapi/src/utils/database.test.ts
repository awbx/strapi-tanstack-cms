import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createRequire } from 'node:module';

import { libpqSSL } from './database.ts';

const require = createRequire(import.meta.url);
const { parse } = require(require.resolve('pg-connection-string', { paths: [require.resolve('pg')] }));

const platform = 'postgresql://v-user:p%40ss@pg-rw.global-postgres.svc:5432/cms_production?sslmode=require';

describe('libpqSSL', () => {
  it("encrypts the platform's connection without verifying its CA", () => {
    const url = libpqSSL(platform)!;
    assert.deepEqual(parse(url).ssl, { rejectUnauthorized: false });
    assert.equal(parse(url).password, 'p@ss');
  });

  it('leaves other modes and an explicit choice alone', () => {
    for (const url of [
      'postgresql://u@h/d?sslmode=verify-full',
      'postgresql://u@h/d?sslmode=require&uselibpqcompat=false',
      'postgresql://u@h/d',
    ]) {
      assert.deepEqual(parse(libpqSSL(url)!).ssl, parse(url).ssl);
    }
    assert.equal(libpqSSL(undefined), undefined);
  });
});
