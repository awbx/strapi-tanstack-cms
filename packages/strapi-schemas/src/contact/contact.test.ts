import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { z } from 'zod';

import { contactFieldsSchema, contactRequestSchema, countLinks } from './index.ts';

const valid = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  message: 'Hello, I would like a demo.',
  consent: true as const,
};

const issuePaths = (input: unknown) => {
  const result = contactRequestSchema.safeParse(input);
  assert.ok(!result.success);
  return result.error.issues.map((issue) => issue.path.join('.'));
};

describe('contact schemas', () => {
  it('trims strings before checking them', () => {
    const result = contactFieldsSchema.safeParse({ ...valid, name: '  Ada  ', email: ' ada@example.com ', company: '  ' });
    assert.ok(result.success);
    assert.equal(result.data.name, 'Ada');
    assert.equal(result.data.email, 'ada@example.com');
    assert.equal(result.data.company, '');
    assert.deepEqual(issuePaths({ ...valid, name: '   ' }), ['name']);
    assert.deepEqual(issuePaths({ ...valid, message: '   short   ' }), ['message']);
  });

  it('applies the length limits', () => {
    assert.deepEqual(issuePaths({ ...valid, name: 'a'.repeat(101) }), ['name']);
    assert.deepEqual(issuePaths({ ...valid, email: `${'a'.repeat(250)}@b.co` }), ['email']);
    assert.deepEqual(issuePaths({ ...valid, company: 'c'.repeat(121) }), ['company']);
    assert.deepEqual(issuePaths({ ...valid, subject: 's'.repeat(151) }), ['subject']);
    assert.deepEqual(issuePaths({ ...valid, message: 'm'.repeat(5001) }), ['message']);
    assert.ok(contactRequestSchema.safeParse({ ...valid, message: 'm'.repeat(5000) }).success);
  });

  it('wants a valid email and consent', () => {
    assert.deepEqual(issuePaths({ ...valid, email: 'not-an-email' }), ['email']);
    assert.deepEqual(issuePaths({ ...valid, consent: false }), ['consent']);
    assert.deepEqual(issuePaths({ ...valid, consent: undefined }), ['consent']);
  });

  it('keeps header-bound fields on one line', () => {
    assert.deepEqual(issuePaths({ ...valid, name: 'Ada\r\nBcc: x@evil.test' }), ['name']);
    assert.deepEqual(issuePaths({ ...valid, subject: 'Hi\nthere' }), ['subject']);
    assert.ok(contactRequestSchema.safeParse({ ...valid, message: 'Line one\nLine two' }).success);
  });

  it('refuses unknown keys', () => {
    assert.deepEqual(issuePaths({ ...valid, status: 'answered' }), ['']);
    assert.deepEqual(issuePaths({ ...valid, ipHash: 'x' }), ['']);
  });

  it('takes only site paths and locale codes as the origin page', () => {
    assert.ok(contactRequestSchema.safeParse({ ...valid, pagePath: '/contact', pageLocale: 'fr' }).success);
    assert.deepEqual(issuePaths({ ...valid, pagePath: 'https://evil.test' }), ['pagePath']);
    assert.deepEqual(issuePaths({ ...valid, pagePath: '//evil.test' }), ['pagePath']);
    assert.deepEqual(issuePaths({ ...valid, pageLocale: 'fr; DROP' }), ['pageLocale']);
  });

  it('is documented as JSON Schema without extra keys', () => {
    const schema = z.toJSONSchema(contactRequestSchema) as { additionalProperties: boolean; required: string[] };
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required.sort(), ['consent', 'email', 'message', 'name']);
  });

  it('counts links', () => {
    assert.equal(countLinks('no links here'), 0);
    assert.equal(countLinks('see https://a.test and http://b.test or www.c.test'), 3);
    assert.equal(countLinks('HTTPS://A.TEST'), 1);
  });
});
