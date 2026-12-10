import { describe, expect, it } from 'vitest'

import { pageQueries } from '@/routes/-queries'
import { articleQueries } from '@/routes/articles/-queries'
import { eventQueries } from '@/routes/events/-queries'

const en = { locale: 'en', defaultLocale: 'en' }
const fr = { locale: 'fr', defaultLocale: 'en' }

describe('detail queries in preview mode', () => {
  it('are the public queries outside preview', () => {
    expect(pageQueries.bySlug('about', en, null).queryKey).toEqual(pageQueries.bySlug('about', en).queryKey)
    expect(pageQueries.bySlug('about', en).queryKey[0]).toBe('get')
  })

  it('never share a cache entry with the public queries, nor across status and locale', () => {
    for (const bySlug of [pageQueries.bySlug, articleQueries.bySlug, eventQueries.bySlug]) {
      const publicKey = bySlug('x', en).queryKey
      const draft = bySlug('x', en, { status: 'draft', locale: 'fr' })
      // Keyed by the page's language (its URL), not the one the preview was opened in.
      expect(draft.queryKey).toEqual(['preview', 'draft', 'en', ...publicKey])
      expect(draft.queryFn).not.toBe(bySlug('x', en).queryFn)
      expect(bySlug('x', en, { status: 'published', locale: 'fr' }).queryKey).not.toEqual(draft.queryKey)
      expect(bySlug('x', fr, { status: 'draft' }).queryKey).not.toEqual(draft.queryKey)
      expect(bySlug('x', fr).queryKey).not.toEqual(publicKey)
    }
  })
})
