// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/lib/i18n/use-t'
import type { SearchResult } from '@/lib/site-search/schema'

import { SearchPageView, type SearchPageViewProps } from './search-page'

afterEach(cleanup)

const hit = (n: number, type: 'page' | 'article' | 'event' = 'article') => ({
  id: `${type}-d${n}-en`,
  type,
  url: `/articles/hit-${n}`,
  title: `Solar hit ${n}`,
  titleSegments: [
    { text: 'Solar', match: true },
    { text: ` hit ${n}`, match: false },
  ],
  snippet: [
    { text: 'about ', match: false },
    { text: 'solar', match: true },
    { text: ' power', match: false },
  ],
  categoryName: 'Energy',
  publishedAt: '2026-11-02T10:00:00.000Z',
  image: null,
})

const results = (overrides: Partial<Extract<SearchResult, { ok: true }>> = {}): SearchResult => ({
  ok: true,
  query: 'solar',
  hits: [hit(1), hit(2)],
  page: 1,
  pageSize: 10,
  totalHits: 2,
  totalPages: 1,
  facets: { page: 1, article: 2, event: 0 },
  ...overrides,
})

async function renderView(props: Partial<SearchPageViewProps>, locale = 'en') {
  const onNavigate = vi.fn()
  const all: SearchPageViewProps = {
    q: 'solar',
    type: null,
    page: 1,
    result: results(),
    action: '/search',
    hrefFor: (s) => `/search?${new URLSearchParams(Object.entries(s).filter(([, v]) => v !== null).map(([k, v]) => [k, String(v)]))}`,
    onNavigate,
    languageName: 'English',
    ...props,
  }
  const rootRoute = createRootRoute({
    component: () => (
      <I18nProvider locale={locale}>
        <SearchPageView {...all} />
      </I18nProvider>
    ),
  })
  // The hits link to these (a link to an unknown route has no href).
  const routeTree = rootRoute.addChildren([
    createRoute({ getParentRoute: () => rootRoute, path: '/search' }),
    createRoute({ getParentRoute: () => rootRoute, path: '/articles/' }),
  ])
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/search'] }) })
  const view = render(<RouterProvider router={router} />)
  await router.load()
  await screen.findByRole('heading', { level: 1, name: locale === 'fr' ? 'Recherche' : 'Search' })
  return { ...view, onNavigate }
}

describe('SearchPageView', () => {
  it('asks for a query when there is none', async () => {
    await renderView({ q: '', result: null })
    expect(screen.getByRole('searchbox', { name: 'Search the site' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'What are you looking for?' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Result types' })).toBeNull()
  })

  it('lists the hits with their highlights, the type tabs with counts', async () => {
    await renderView({})
    expect(screen.getByRole('status').textContent).toBe('2 results for “solar”.')
    const tabs = within(screen.getByRole('navigation', { name: 'Result types' })).getAllByRole('link')
    expect(tabs.map((t) => t.textContent)).toEqual(['All3', 'Pages1', 'Articles2', 'Events0'])
    expect(tabs[0]!.getAttribute('aria-current')).toBe('page')

    const titles = screen.getAllByRole('heading', { level: 2 })
    expect(titles.map((h) => h.textContent)).toEqual(['Solar hit 1', 'Solar hit 2'])
    const link = screen.getByRole('link', { name: 'Solar hit 1' })
    expect(link.getAttribute('href')).toBe('/articles/hit-1')
    expect(titles[0]!.querySelector('mark')?.textContent).toBe('Solar')
    expect(screen.getAllByText('solar', { selector: 'mark' })).toHaveLength(2)
  })

  it('switches type through the tabs', async () => {
    const { onNavigate } = await renderView({})
    fireEvent.click(screen.getByRole('link', { name: 'Pages1' }))
    expect(onNavigate).toHaveBeenCalledWith({ type: 'page', page: 1 })
  })

  it('says so when nothing matches, and offers all types when another has hits', async () => {
    await renderView({ type: 'event', result: results({ hits: [], totalHits: 0, totalPages: 0 }) })
    expect(screen.getByRole('heading', { name: 'No results for “solar”' })).toBeTruthy()
    expect(screen.getByText('Nothing in events, but 3 results elsewhere.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Show all results' }).getAttribute('href')).toBe('/search?page=1')
  })

  it('suggests other words when nothing matches at all', async () => {
    await renderView({ result: results({ hits: [], totalHits: 0, totalPages: 0, facets: { page: 0, article: 0, event: 0 } }) })
    expect(screen.getByText('Check the spelling, or try fewer or different words.')).toBeTruthy()
  })

  it('shows "search unavailable" instead of an error page', async () => {
    await renderView({ result: { ok: false, error: 'unavailable', message: 'Search is unavailable right now. Please try again in a moment.' } })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Search is unavailable')
    expect(screen.queryAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Search is unavailable'])
  })

  it('paginates', async () => {
    const { onNavigate } = await renderView({ page: 2, result: results({ page: 2, totalHits: 25, totalPages: 3 }) })
    const pagination = screen.getByRole('navigation', { name: 'Pagination' })
    expect(within(pagination).getByRole('link', { name: 'Page 3' }).getAttribute('href')).toBe('/search?page=3')
    fireEvent.click(within(pagination).getByRole('link', { name: /Next/ }))
    expect(onNavigate).toHaveBeenCalledWith({ page: 3 }, { scroll: true })
  })

  it('submits the form as a new search', async () => {
    const { onNavigate } = await renderView({})
    const box = screen.getByRole('searchbox', { name: 'Search the site' })
    fireEvent.change(box, { target: { value: '  wind  ' } })
    fireEvent.submit(box.closest('form')!)
    expect(onNavigate).toHaveBeenCalledWith({ q: 'wind', type: null, page: 1 })
  })

  it('speaks French on French pages: labels, plurals and type tabs', async () => {
    await renderView({ languageName: 'français' }, 'fr')
    expect(screen.getByRole('searchbox', { name: 'Rechercher sur le site' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('2 résultats pour « solar ».')
    const tabs = within(screen.getByRole('navigation', { name: 'Types de résultats' })).getAllByRole('link')
    expect(tabs.map((t) => t.textContent)).toEqual(['Tout3', 'Pages1', 'Articles2', 'Événements0'])
  })
})
