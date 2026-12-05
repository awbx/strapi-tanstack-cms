import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { z } from 'zod';

import {
  changePasswordSchema,
  magicLinkSendSchema,
  oauthCallbackSchema,
  phoneVerifySchema,
  signUpEmailSchema,
  authResponseSchema,
  authMeResponseSchema,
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

  it('changes the password only to a new, confirmed one', () => {
    const base = { currentPassword: 'old password', password: 'new password', passwordConfirmation: 'new password' };
    assert.ok(changePasswordSchema.safeParse(base).success);
    assert.ok(!changePasswordSchema.safeParse({ ...base, passwordConfirmation: 'other password' }).success);
    assert.ok(!changePasswordSchema.safeParse({ ...base, currentPassword: 'new password' }).success);
  });

  it('only takes provider names', () => {
    assert.ok(oauthCallbackSchema.safeParse({ provider: 'google' }).success);
    assert.ok(!oauthCallbackSchema.safeParse({ provider: '../users' }).success);
    assert.ok(!oauthCallbackSchema.safeParse({ provider: 'Google' }).success);
  });

  it('the session role carries only its type and name', () => {
    const user = {
      id: 1,
      documentId: 'u1',
      username: 'ada',
      email: 'ada@example.com',
      provider: 'local',
      confirmed: true,
      blocked: false,
      createdAt: '',
      updatedAt: '',
    };
    const parsed = authMeResponseSchema.parse({ user: { ...user, role: { id: 3, type: 'member', name: 'Member', description: 'x' } } });
    assert.deepEqual(parsed.user.role, { type: 'member', name: 'Member' });
    assert.ok(authMeResponseSchema.safeParse({ user: { ...user, role: null } }).success);
  });

  it('converts to JSON Schema for the OpenAPI spec', () => {
    for (const schema of [magicLinkSendSchema, phoneVerifySchema, signUpEmailSchema, authResponseSchema, authMeResponseSchema]) {
      assert.equal(z.toJSONSchema(schema).type, 'object');
    }
  });
});
