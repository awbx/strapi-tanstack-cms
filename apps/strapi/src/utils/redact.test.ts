import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { errorText, redactEmails } from './redact.ts';

describe('redactEmails', () => {
  it('removes plain and URL-encoded addresses, keeps the rest', () => {
    assert.equal(redactEmails('550 5.1.1 <Ada.L+news@Example.co.uk>: Recipient address rejected'), '550 5.1.1 <[address]>: Recipient address rejected');
    assert.equal(redactEmails('brevo: PUT /v3/contacts/ada%40example.com answered 400: Contact ada@example.com is blacklisted'), 'brevo: PUT /v3/contacts/[address] answered 400: Contact [address] is blacklisted');
    assert.equal(redactEmails('connect ECONNREFUSED 127.0.0.1:587'), 'connect ECONNREFUSED 127.0.0.1:587');
    assert.equal(errorText(new Error('to x@y.io failed')), 'to [address] failed');
  });
});
