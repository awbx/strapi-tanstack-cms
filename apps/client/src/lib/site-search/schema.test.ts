import { skipToken } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { searchQueries } from './queries'
import { normalizeSearchParams, SEARCH_PAGE_SIZE, searchInputSchema } from './schema'

const searchFn = vi.hoisted(() => vi.fn(async (_: unknown) => ({ ok: true })))
vi.mock('./server-fns', () => ({ searchFn }))

describe('searchInputSchema', () => {
  it('accepts a query in a locale, with defaults', () => {
    expect(searchInputSchema.parse({ q: '  solar  ', locale: 'fr' })).toEqual({
      q: 'solar',
      locale: 'fr',
      type: null,
      page: 1,
      pageSize: SEARCH_PAGE_SIZE,
    })
  })

  it('limits the query length, the page size and the page', () => {
    expect(searchInputSchema.safeParse({ q: 'x'.repeat(200), locale: 'en' }).success).toBe(true)
    expect(searchInputSchema.safeParse({ q: 'x'.repeat(201), locale: 'en' }).success).toBe(false)
    expect(searchInputSchema.safeParse({ q: '   ', locale: 'en' }).success).toBe(false)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en', pageSize: 20 }).success).toBe(true)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en', pageSize: 21 }).success).toBe(false)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en', page: 0 }).success).toBe(false)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en', page: 1.5 }).success).toBe(false)
  })

  it('takes only known types and locale codes', () => {
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en', type: 'event' }).success).toBe(true)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en', type: 'category' }).success).toBe(false)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'en" OR 1=1' }).success).toBe(false)
    expect(searchInputSchema.safeParse({ q: 'a', locale: 'pt-BR' }).success).toBe(true)
  })
})

describe('normalizeSearchParams', () => {
  it('trims, clips and bounds what the URL holds', () => {
    expect(normalizeSearchParams({})).toEqual({ q: '', type: null, page: 1 })
    expect(normalizeSearchParams({ q: '  hi ', type: 'page', page: 3 })).toEqual({ q: 'hi', type: 'page', page: 3 })
    expect(normalizeSearchParams({ q: 'x'.repeat(300) }).q).toHaveLength(200)
    expect(normalizeSearchParams({ q: 'a', page: -4 }).page).toBe(1)
    expect(normalizeSearchParams({ q: 'a', page: 9999 }).page).toBe(50)
  })
})

describe('searchQueries.results', () => {
  it('keys by locale, query, type, page and size, and calls the server function', async () => {
    const options = searchQueries.results({ q: ' solar ', locale: 'fr', type: 'article', page: 2 })
    expect(options.queryKey).toEqual(['search', 'fr', 'solar', 'article', 2, SEARCH_PAGE_SIZE])
    expect(typeof options.queryFn).toBe('function')
    await (options.queryFn as () => Promise<unknown>)()
    expect(searchFn).toHaveBeenCalledWith({ data: { q: 'solar', locale: 'fr', type: 'article', page: 2, pageSize: SEARCH_PAGE_SIZE } })
  })

  it('never runs without a valid query', () => {
    expect(searchQueries.results({ q: '', locale: 'en' }).queryFn).toBe(skipToken)
    expect(searchQueries.results({ q: 'a', locale: 'en', pageSize: 50 }).queryFn).toBe(skipToken)
  })
})
