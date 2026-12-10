import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { bannerHash, isBannerDismissed } from '@/lib/banner-dismissal'

import { type Announcement, marqueeDuration, NotificationBanner, splitBannerText } from './notification-banner'

describe('splitBannerText', () => {
  it('turns "[label](url)" into a link and line breaks into spaces', () => {
    expect(splitBannerText('Built with the starter.\n[View other starters](https://example.com/starters)')).toEqual([
      { text: 'Built with the starter. ' },
      { text: 'View other starters', url: 'https://example.com/starters' },
    ])
  })

  it('keeps text around several links, site-relative and mailto included', () => {
    expect(splitBannerText('See [events](/events) or [write](mailto:a@b.c) today')).toEqual([
      { text: 'See ' },
      { text: 'events', url: '/events' },
      { text: ' or ' },
      { text: 'write', url: 'mailto:a@b.c' },
      { text: ' today' },
    ])
  })

  it('leaves plain text and unsafe schemes as text, never markup', () => {
    expect(splitBannerText('Just <b>text</b>')).toEqual([{ text: 'Just <b>text</b>' }])
    expect(splitBannerText('[x](javascript:alert(1))')).toEqual([{ text: '[x](javascript:alert(1)' }, { text: ')' }])
  })
})

const announcements: Announcement[] = [
  { id: 1, text: 'Events are live. [See the dates](/events)', type: 'info' },
  { id: 2, text: '', type: 'alert' },
  { id: 3, text: 'Plans are 20% off. [Compare plans](https://example.com/pricing)', type: 'warning' },
]

/** The server render of the bar as the root layout renders it, with the visitor's dismissal cookie. */
async function serverRender(items: Announcement[], cookie: string | null = null) {
  const rootRoute = createRootRoute({
    component: () => <NotificationBanner items={items} dismissed={isBannerDismissed(cookie, items)} />,
  })
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  return renderToString(<RouterProvider router={router} />)
}

describe('NotificationBanner (server render)', () => {
  it('renders nothing without an announcement that has text', async () => {
    expect(await serverRender([])).not.toContain('Announcements')
    expect(await serverRender([{ id: 1, text: '  ', type: 'info' }])).not.toContain('Announcements')
  })

  it('runs several announcements as a ticker: a second, hidden copy whose links take no focus', async () => {
    const html = await serverRender(announcements)
    expect(html).toContain('role="region" aria-label="Announcements"')
    expect(html).toContain('animate-marquee')
    expect(html).toContain(`--marquee-duration:${marqueeDuration([announcements[0], announcements[2]])}s`)
    expect(html.match(/See the dates/g)).toHaveLength(3) // ticker, its copy, the reduced-motion stepper
    expect(html.match(/<ul[^>]*aria-hidden="true"/g)).toHaveLength(1)
    expect(html.match(/tabindex="-1"/g)).toHaveLength(2) // the copy's two links
    expect(html).toContain('href="/events"')
    expect(html).toContain('href="https://example.com/pricing"')
    expect(html).toContain('aria-label="Next announcement"')
  })

  it('shows a single announcement still and centred, without a copy', async () => {
    const html = await serverRender([announcements[0]])
    expect(html).not.toContain('animate-marquee')
    expect(html).not.toMatch(/<ul[^>]*aria-hidden="true"/)
    expect(html.match(/See the dates/g)).toHaveLength(1)
    expect(html).toContain('justify-center')
  })

  it('is not rendered when the cookie holds the current announcements; an older hash shows it again', async () => {
    expect(await serverRender(announcements, bannerHash(announcements))).not.toContain('Announcements')
    expect(await serverRender(announcements, bannerHash([announcements[0]]))).toContain('Announcements')
  })
})
