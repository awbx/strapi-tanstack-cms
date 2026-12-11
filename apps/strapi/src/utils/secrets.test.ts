import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assertProductionSecrets, weakSecrets } from './secrets.ts';

const strong = (seed: string) => `${seed}-${'k7Qp2vX9'.repeat(5)}`;
const good = {
  APP_KEYS: `${strong('a')},${strong('b')}`,
  ADMIN_JWT_SECRET: strong('admin'),
  JWT_SECRET: strong('jwt'),
  API_TOKEN_SALT: strong('api'),
  TRANSFER_TOKEN_SALT: strong('transfer'),
  ENCRYPTION_KEY: strong('enc'),
};

describe('production secrets', () => {
  it('accepts long, generated values', () => {
    assert.deepEqual(weakSecrets(good), []);
    assert.doesNotThrow(() => assertProductionSecrets({ ...good, NODE_ENV: 'production' }));
  });

  it('refuses placeholders, short and missing values, naming them only', () => {
    const env = { ...good, APP_KEYS: 'toBeModified1,toBeModified2', JWT_SECRET: 'short', API_TOKEN_SALT: `change-me-${'x'.repeat(40)}`, ENCRYPTION_KEY: '' };
    assert.deepEqual(weakSecrets(env), ['APP_KEYS', 'JWT_SECRET', 'API_TOKEN_SALT', 'ENCRYPTION_KEY']);
    assert.throws(() => assertProductionSecrets({ ...env, NODE_ENV: 'production' }), (error: Error) => {
      assert.match(error.message, /APP_KEYS, JWT_SECRET, API_TOKEN_SALT, ENCRYPTION_KEY/);
      assert.ok(!error.message.includes('toBeModified'), 'never the value');
      return true;
    });
    assert.deepEqual(weakSecrets({ ...good, ADMIN_JWT_SECRET: `${'x'.repeat(40)}example` }), ['ADMIN_JWT_SECRET']);
  });

  it('only in production', () => {
    assert.doesNotThrow(() => assertProductionSecrets({ NODE_ENV: 'development', APP_KEYS: 'a,b' }));
    assert.doesNotThrow(() => assertProductionSecrets({ NODE_ENV: 'test' }));
  });
});
