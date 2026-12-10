import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RELATED_ARTICLES, relatedArticlesQuerySchema } from './index.ts';

describe('related articles query', () => {
  it('defaults the limit to 3 and keeps the locale', () => {
    assert.deepEqual(relatedArticlesQuerySchema.parse({}), { limit: RELATED_ARTICLES.defaultLimit });
    assert.deepEqual(relatedArticlesQuerySchema.parse({ locale: 'fr', limit: '6' }), { locale: 'fr', limit: 6 });
    assert.deepEqual(relatedArticlesQuerySchema.parse({ limit: '1' }), { limit: 1 });
  });

  it('refuses a limit outside 1–6 or not a whole number', () => {
    for (const limit of ['0', '7', '2.5', '-1', 'three', '']) {
      assert.equal(relatedArticlesQuerySchema.safeParse({ limit }).success, false, `limit=${limit}`);
    }
  });
});
