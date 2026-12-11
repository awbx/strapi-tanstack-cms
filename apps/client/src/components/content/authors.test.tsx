// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import type * as React from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { ArticleCard } from './article-card'
import { AuthorBox } from './authors'

afterEach(cleanup)

const bio = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Écrit sur les équipes.' }] }] })

const maya = { name: 'Maya Okafor', slug: 'maya-okafor', avatar: { url: '/uploads/maya.jpg', alternativeText: 'Maya' } }
const lucas = { name: 'Lucas Ferreira', slug: 'lucas-ferreira', avatar: null }

const article = {
  documentId: 'a1',
  slug: 'planifier',
  title: 'Planifier à distance',
  excerpt: null,
  publishedAt: '2026-03-01T10:00:00.000Z',
  readingTime: 5,
  coverImage: null,
  category: null,
  authors: [maya, lucas],
  tags: [
    { name: 'Planification', slug: 'planification' },
    { name: 'Travail à distance', slug: 'travail-a-distance' },
  ],
}

/** `children` on a page at `path`, with the app's locale-prefixed article, tag and author routes. */
async function renderAt(path: string, children: React.ReactNode) {
  const rootRoute = createRootRoute({ component: Outlet })
  const routes = ['/{-$locale}/articles/$articleSlug', '/{-$locale}/tags/$tagSlug', '/{-$locale}/authors/$authorSlug'].map((routePath) =>
    createRoute({ getParentRoute: () => rootRoute, path: routePath, component: () => <>{children}</> }),
  )
  const router = createRouter({ routeTree: rootRoute.addChildren(routes), history: createMemoryHistory({ initialEntries: [path] }) })
  render(<RouterProvider router={router} />)
  await router.load()
}

describe('article card', () => {
  it("links each author's name to their page and each tag to its page, in the page's language", async () => {
    await renderAt('/fr/articles/autre', <ArticleCard article={article} />)
    expect((await screen.findByRole('link', { name: 'Maya Okafor' })).getAttribute('href')).toBe('/fr/authors/maya-okafor')
    expect(screen.getByRole('link', { name: 'Lucas Ferreira' }).getAttribute('href')).toBe('/fr/authors/lucas-ferreira')
    const tags = within(screen.getByRole('list', { name: 'Tags' })).getAllByRole('link')
    expect(tags.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['#Planification', '/fr/tags/planification'],
      ['#Travail à distance', '/fr/tags/travail-a-distance'],
    ])
    // The title still opens the article.
    expect(screen.getByRole('link', { name: 'Planifier à distance' }).getAttribute('href')).toBe('/fr/articles/planifier')
  })

  it('shows the photo, or the initials when an author has none', async () => {
    await renderAt('/articles/x', <ArticleCard article={article} />)
    await screen.findByRole('link', { name: 'Maya Okafor' })
    expect(document.body.querySelector('img[src$="/uploads/maya.jpg"]')).toBeTruthy()
    expect(screen.getByText('LF').getAttribute('aria-hidden')).toBe('true')
  })

  it('has no byline or tags when the article has none', async () => {
    await renderAt('/articles/x', <ArticleCard article={{ ...article, authors: [], tags: [] }} />)
    await screen.findByRole('link', { name: 'Planifier à distance' })
    expect(screen.queryByRole('list', { name: 'Tags' })).toBeNull()
    expect(screen.queryByTestId('author-name')).toBeNull()
  })
})

describe('AuthorBox', () => {
  it('shows each author: name linking to their page, role, bio and links elsewhere', async () => {
    await renderAt(
      '/fr/articles/autre',
      <AuthorBox authors={[{ ...maya, role: 'Responsable', bio, socialLinks: [{ text: 'Mastodon', url: 'https://mastodon.social/@maya', newTab: true }] }]} />,
    )
    expect(await screen.findByRole('heading', { name: 'About the author' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Maya Okafor' }).getAttribute('href')).toBe('/fr/authors/maya-okafor')
    expect(screen.getByText('Responsable')).toBeTruthy()
    expect(screen.getByText('Écrit sur les équipes.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'All articles by Maya Okafor' }).getAttribute('href')).toBe('/fr/authors/maya-okafor')
    const social = screen.getByRole('link', { name: 'Mastodon' })
    expect(social.getAttribute('rel')).toBe('me noopener noreferrer')
    expect(social.getAttribute('target')).toBe('_blank')
  })

  it('renders nothing without authors', async () => {
    await renderAt('/articles/x', <AuthorBox authors={[]} />)
    expect(screen.queryByRole('heading', { name: /About the author/ })).toBeNull()
  })
})
