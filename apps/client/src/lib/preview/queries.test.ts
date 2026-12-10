import { describe, expect, it } from 'vitest'

import { pageQueries } from '@/routes/-queries'
import { articleQueries } from '@/routes/articles/-queries'
import { eventQueries } from '@/routes/events/-queries'

describe('detail queries in preview mode', () => {
  it('are the public queries outside preview', () => {
    expect(pageQueries.bySlug('about', null).queryKey).toEqual(pageQueries.bySlug('about').queryKey)
    expect(pageQueries.bySlug('about').queryKey[0]).toBe('get')
  })

  it('never share a cache entry with the public queries, nor across status and locale', () => {
    for (const bySlug of [pageQueries.bySlug, articleQueries.bySlug, eventQueries.bySlug]) {
      const publicKey = bySlug('x').queryKey
      const draft = bySlug('x', { status: 'draft', locale: 'fr' })
      expect(draft.queryKey).toEqual(['preview', 'draft', 'fr', ...publicKey])
      expect(draft.queryFn).not.toBe(bySlug('x').queryFn)
      expect(bySlug('x', { status: 'published', locale: 'fr' }).queryKey).not.toEqual(draft.queryKey)
      expect(bySlug('x', { status: 'draft' }).queryKey).toEqual(['preview', 'draft', null, ...publicKey])
    }
  })
})
