// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { RelatedArticles } from './related-articles'

afterEach(cleanup)

const card = (slug: string, title: string) => ({
  documentId: `doc-${slug}`,
  slug,
  title,
  excerpt: `About ${title}`,
  publishedAt: '2026-03-01T10:00:00.000Z',
  readingTime: 5,
  coverImage: null,
  category: { name: 'Technology' },
})

const articles = [card('designing-for-calm', 'Designing for calm'), card('autumn-meetups', 'Autumn meetups'), card('migrating', 'Migrating')]

/** The section on an article page at `path`, under the app's locale-prefixed article route. */
async function renderAt(path: string, props: ComponentProps<typeof RelatedArticles>) {
  const rootRoute = createRootRoute({ component: Outlet })
  const article = createRoute({
    getParentRoute: () => rootRoute,
    path: '/{-$locale}/articles/$articleSlug',
    component: () => <RelatedArticles {...props} />,
  })
  const router = createRouter({ routeTree: rootRoute.addChildren([article]), history: createMemoryHistory({ initialEntries: [path] }) })
  const view = render(<RouterProvider router={router} />)
  await router.load()
  return view
}

describe('RelatedArticles', () => {
  it('shows a heading and a card per article', async () => {
    await renderAt('/articles/remote-first-planning', { articles })
    expect(await screen.findByRole('heading', { level: 2, name: 'Related articles' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Designing for calm', 'Autumn meetups', 'Migrating'])
  })

  it('links to the articles in the default locale without a prefix', async () => {
    await renderAt('/articles/remote-first-planning', { articles })
    const link = await screen.findByRole('link', { name: 'Designing for calm' })
    expect(link.getAttribute('href')).toBe('/articles/designing-for-calm')
  })

  it("keeps the page's locale prefix in the links", async () => {
    await renderAt('/fr/articles/planifier', { articles })
    const hrefs = (await screen.findAllByRole('link')).map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(['/fr/articles/designing-for-calm', '/fr/articles/autumn-meetups', '/fr/articles/migrating'])
  })

  it('marks the language of the cards on a fallback page', async () => {
    await renderAt('/fr/articles/remote-first-planning', { articles, lang: 'en' })
    const heading = await screen.findByRole('heading', { level: 2, name: 'Related articles' })
    expect(heading.closest('section')?.getAttribute('lang')).toBe('en')
  })

  it('renders nothing without related articles', async () => {
    const { container } = await renderAt('/articles/remote-first-planning', { articles: [] })
    expect(container.querySelector('section')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Related articles' })).toBeNull()
  })
})
