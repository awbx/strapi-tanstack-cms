// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { clearDraft, DRAFT_MAX_AGE_MS, loadDraft, saveDraft } from './model'
import { privateHeaders, tokenMeta } from './page'

describe('a form page carrying its secret token', () => {
  it('is never sent as a referrer (header and meta tag)', () => {
    expect(privateHeaders(true)).toEqual({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer' })
    expect(privateHeaders(false)['referrer-policy']).toBeUndefined()
    expect(tokenMeta(true)).toEqual([{ name: 'referrer', content: 'no-referrer' }])
    expect(tokenMeta(false)).toEqual([])
  })
})

describe('drafts in the browser', () => {
  afterEach(() => clearDraft('draft-form', 1))

  it('are dropped after 2 hours (personal data on a shared computer)', () => {
    expect(DRAFT_MAX_AGE_MS).toBeLessThanOrEqual(2 * 60 * 60 * 1000)
    const savedAt = Date.parse('2026-06-01T12:00:00Z')
    saveDraft('draft-form', 1, { values: { name: 'Ada' }, step: 0, files: {}, savedAt })
    expect(loadDraft('draft-form', 1, savedAt + 60 * 60 * 1000)?.values).toEqual({ name: 'Ada' })
    expect(loadDraft('draft-form', 1, savedAt + 2 * 60 * 60 * 1000 + 1)).toBeNull()
  })
})
