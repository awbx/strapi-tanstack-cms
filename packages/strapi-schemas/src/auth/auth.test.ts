import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { z } from 'zod';

import {
  magicLinkSendSchema,
  phoneVerifySchema,
  signUpEmailSchema,
  authResponseSchema,
} from './index.ts';

describe('auth schemas', () => {
  it('accepts E.164 numbers only', () => {
    assert.ok(phoneVerifySchema.safeParse({ phoneNumber: '+212612345678', code: '123456' }).success);
    assert.ok(!phoneVerifySchema.safeParse({ phoneNumber: '0612345678', code: '123456' }).success);
    assert.ok(!phoneVerifySchema.safeParse({ phoneNumber: '+212 6 12 34 56 78', code: '123456' }).success);
    assert.ok(!phoneVerifySchema.safeParse({ phoneNumber: '+10000000000', code: '123456' }).success);
    assert.ok(!phoneVerifySchema.safeParse({ phoneNumber: '+212612345678', code: '12345' }).success);
  });

  it('only takes relative callback paths', () => {
    assert.ok(magicLinkSendSchema.safeParse({ email: 'a@b.co', callbackURL: '/account' }).success);
    assert.ok(!magicLinkSendSchema.safeParse({ email: 'a@b.co', callbackURL: 'https://evil.test' }).success);
    assert.ok(!magicLinkSendSchema.safeParse({ email: 'a@b.co', callbackURL: '//evil.test' }).success);
    assert.ok(!magicLinkSendSchema.safeParse({ email: 'a@b.co', callbackURL: '/\\evil.test' }).success);
  });

  it('caps passwords at 72 bytes', () => {
    const base = { username: 'someone', email: 'a@b.co' };
    assert.ok(signUpEmailSchema.safeParse({ ...base, password: 'correct horse' }).success);
    assert.ok(!signUpEmailSchema.safeParse({ ...base, password: 'é'.repeat(37) }).success);
  });

  it('converts to JSON Schema for the OpenAPI spec', () => {
    for (const schema of [magicLinkSendSchema, phoneVerifySchema, signUpEmailSchema, authResponseSchema]) {
      assert.equal(z.toJSONSchema(schema).type, 'object');
    }
  });
});
