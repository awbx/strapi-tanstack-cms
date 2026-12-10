import { QueryClient, type FetchQueryOptions } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { isFallback, withLocaleFallback } from './fallback'

/** A detail query like $api's: its request is read from the key it is called with. */
function fakeDetail(store: Record<string, unknown>) {
  const fetch = vi.fn(async (locale: string) => {
    if (!(locale in store)) return { data: [] }
    const value = store[locale]
    if (value instanceof Error) throw value
    return { data: [value] }
  })
  const make = (locale: string) => ({
    queryKey: ['get', '/pages', { locale }] as const,
    queryFn: ({ queryKey }: { queryKey: readonly unknown[] }) => fetch((queryKey[2] as { locale: string }).locale),
  })
  return { make, fetch }
}

const run = (options: ReturnType<ReturnType<typeof fakeDetail>['make']>) =>
  new QueryClient().fetchQuery(options as unknown as FetchQueryOptions)

describe('withLocaleFallback', () => {
  it('is the plain query in the default locale', () => {
    const { make } = fakeDetail({})
    expect(withLocaleFallback(make, 'en', 'en').queryKey).toEqual(make('en').queryKey)
  })

  it("serves the page's language when the document has a version in it", async () => {
    const { make, fetch } = fakeDetail({ fr: { locale: 'fr' }, en: { locale: 'en' } })
    expect(await run(withLocaleFallback(make, 'fr', 'en'))).toEqual({ data: [{ locale: 'fr' }] })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("falls back to the default locale's version when there is none", async () => {
    const { make, fetch } = fakeDetail({ en: { locale: 'en' } })
    const options = withLocaleFallback(make, 'fr', 'en')
    expect(await run(options)).toEqual({ data: [{ locale: 'en' }] })
    expect(fetch.mock.calls).toEqual([['fr'], ['en']])
    // Its own cache entry: never answers the plain French query.
    expect(options.queryKey).not.toEqual(make('fr').queryKey)
  })

  it('is empty (the route 404s) when no locale has the document', async () => {
    const { make } = fakeDetail({})
    expect(await run(withLocaleFallback(make, 'fr', 'en'))).toEqual({ data: [] })
  })

  it("falls back on Strapi's 404 (a single type without that locale), not on other errors", async () => {
    const notFound = Object.assign(new Error('nf'), { error: { status: 404 } })
    expect(await run(withLocaleFallback(fakeDetail({ fr: notFound, en: { locale: 'en' } }).make, 'fr', 'en'))).toEqual({
      data: [{ locale: 'en' }],
    })
    const down = Object.assign(new Error('down'), { error: { status: 500 } })
    await expect(run(withLocaleFallback(fakeDetail({ fr: down, en: { locale: 'en' } }).make, 'fr', 'en'))).rejects.toBe(down)
  })
})

describe('isFallback', () => {
  it("is whether the document is another language's version", () => {
    expect(isFallback({ locale: 'en' }, 'fr')).toBe(true)
    expect(isFallback({ locale: 'fr' }, 'fr')).toBe(false)
    expect(isFallback({}, 'fr')).toBe(false)
    expect(isFallback(undefined, 'fr')).toBe(false)
  })
})
