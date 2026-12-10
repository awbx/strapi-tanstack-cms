import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  newsletterFieldsSchema,
  newsletterSubscribeRequestSchema,
  newsletterUnsubscribeRequestSchema,
} from './index.ts';

describe('newsletter schemas', () => {
  it('trims and checks the email', () => {
    assert.deepEqual(newsletterFieldsSchema.parse({ email: '  ada@example.com ' }), { email: 'ada@example.com' });
    assert.ok(!newsletterFieldsSchema.safeParse({ email: 'nope' }).success);
    assert.ok(!newsletterFieldsSchema.safeParse({ email: '' }).success);
  });

  it('accepts the form extras and refuses unknown keys and server-only sources', () => {
    const ok = newsletterSubscribeRequestSchema.safeParse({
      email: 'ada@example.com',
      locale: 'fr',
      source: 'footer',
      consentText: 'I agree',
      website: '',
      elapsedMs: 4000,
    });
    assert.ok(ok.success);
    assert.ok(!newsletterSubscribeRequestSchema.safeParse({ email: 'ada@example.com', source: 'admin' }).success);
    assert.ok(!newsletterSubscribeRequestSchema.safeParse({ email: 'ada@example.com', status: 'subscribed' }).success);
    assert.ok(!newsletterSubscribeRequestSchema.safeParse({ email: 'ada@example.com', locale: '../x' }).success);
  });

  it('the unsubscribe body is a token or the RFC 8058 one-click field', () => {
    assert.ok(newsletterUnsubscribeRequestSchema.safeParse({ token: 'x'.repeat(40) }).success);
    assert.ok(newsletterUnsubscribeRequestSchema.safeParse({ 'List-Unsubscribe': 'One-Click' }).success);
    assert.ok(!newsletterUnsubscribeRequestSchema.safeParse({ 'List-Unsubscribe': 'Twice' }).success);
  });
});
