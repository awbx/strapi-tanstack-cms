import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PHONE_PATTERN, COLOR_PATTERN, FILE_REF_PATTERN } from './fields.ts';
import { unsafePatternReason } from './regex-safety.ts';

describe('unsafePatternReason', () => {
  it('refuses nested repetition and backreferences', () => {
    for (const pattern of ['(a+)+', '^(a+)+$', '([a-z]+)*', '^(\\w+\\s?)*$', '(?:a|b+){2,}', '((ab)*c)+', '(a{1,10})+', '(.*)*', '^(.)\\1$', '(?<x>a)\\k<x>']) {
      assert.ok(unsafePatternReason(pattern), pattern);
    }
  });

  it('accepts the usual patterns', () => {
    for (const pattern of [
      PHONE_PATTERN,
      COLOR_PATTERN,
      FILE_REF_PATTERN,
      '^[0-9]{4,8}$',
      '^(\\+33|0)[1-9](\\d{2}){4}$',
      '^[a-z]+(-[a-z]+)*$',
      '^\\w+(\\.\\w+)*@example\\.com$',
      '^(https?://|mailto:)',
      '^[A-Z]{2}[0-9]{2}( ?[A-Z0-9]{4}){2,7}$',
      '\\p{L}+',
    ]) {
      assert.equal(unsafePatternReason(pattern), null, pattern);
    }
  });

  it('refuses what it cannot parse', () => {
    assert.ok(unsafePatternReason('(a'));
  });
});
