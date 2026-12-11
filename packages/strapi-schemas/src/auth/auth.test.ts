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
  profileCompleteSchema,
  profilePreferencesSchema,
  profileUpdateSchema,
  profileWorkSchema,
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

  it('refuses control characters and backslashes in callback paths', () => {
    for (const callbackURL of ['/\t/evil.test', '/\n/evil.test', '/a\\b', '/%0a', '/ok\u0000', '/x\u007f', '/ ']) {
      const parsed = magicLinkSendSchema.safeParse({ email: 'a@b.co', callbackURL });
      assert.ok(callbackURL === '/%0a' ? parsed.success : !parsed.success, JSON.stringify(callbackURL));
    }
    assert.ok(magicLinkSendSchema.safeParse({ email: 'a@b.co', callbackURL: '/account?link=email#x' }).success);
  });

  it('magic link: a purpose (signIn or link), and no unknown fields', () => {
    assert.ok(magicLinkSendSchema.safeParse({ email: 'a@b.co', purpose: 'link' }).success);
    assert.ok(!magicLinkSendSchema.safeParse({ email: 'a@b.co', purpose: 'admin' }).success);
    assert.ok(!magicLinkSendSchema.safeParse({ email: 'a@b.co', extra: 1 }).success);
    assert.ok(!phoneVerifySchema.safeParse({ phoneNumber: '+212612345678', code: '123456', extra: 1 }).success);
  });

  it('usernames never contain @ (they would shadow an email at sign-in)', () => {
    assert.ok(!profileUpdateSchema.safeParse({ username: 'ada@example.com' }).success);
    assert.ok(!signUpEmailSchema.safeParse({ username: 'ada@example.com', email: 'a@b.co', password: 'correct horse' }).success);
    assert.ok(profileUpdateSchema.safeParse({ username: 'ada.lovelace' }).success);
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

  it('profile update: only profile fields, strictly', () => {
    assert.ok(profileUpdateSchema.safeParse({ firstName: 'Ada', interests: ['technology'], teamSize: '', complete: true }).success);
    assert.ok(profileUpdateSchema.safeParse({ jobTitle: null, company: null, teamSize: null }).success);
    for (const forbidden of [{ role: 1 }, { email: 'x@y.co' }, { confirmed: true }, { blocked: false }, { provider: 'x' }, { profileCompletedAt: '2026-01-01' }, { id: 2 }]) {
      assert.ok(!profileUpdateSchema.safeParse({ firstName: 'Ada', ...forbidden }).success, JSON.stringify(forbidden));
    }
    assert.ok(!profileUpdateSchema.safeParse({ language: 'de' }).success);
    assert.ok(!profileUpdateSchema.safeParse({ interests: ['cooking'] }).success);
    assert.ok(!profileUpdateSchema.safeParse({ firstName: '   ' }).success);
    assert.ok(!profileUpdateSchema.safeParse({ username: 'ab' }).success);
  });

  it('a complete profile has a name, a username and a language', () => {
    const about = { firstName: 'Ada', lastName: 'Lovelace', username: 'ada' };
    assert.ok(profileCompleteSchema.safeParse({ ...about, language: 'fr' }).success);
    assert.ok(!profileCompleteSchema.safeParse({ ...about, language: null }).success);
    assert.ok(!profileCompleteSchema.safeParse({ ...about, lastName: null, language: 'en' }).success);
    // The work step is optional: empty strings pass.
    assert.ok(profileWorkSchema.safeParse({ jobTitle: '', company: '', teamSize: '' }).success);
    assert.ok(!profilePreferencesSchema.safeParse({ language: '', newsletter: false, interests: [] }).success);
  });

  it('converts to JSON Schema for the OpenAPI spec', () => {
    for (const schema of [magicLinkSendSchema, phoneVerifySchema, signUpEmailSchema, authResponseSchema, authMeResponseSchema, profileUpdateSchema]) {
      assert.equal(z.toJSONSchema(schema).type, 'object');
    }
  });
});
