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

  it('leaves plain text as text, never markup, and drops unsafe link URLs', () => {
    expect(splitBannerText('Just <b>text</b>')).toEqual([{ text: 'Just <b>text</b>' }])
    expect(splitBannerText('[x](javascript:alert)')).toEqual([{ text: 'x' }])
  })

  it('reads the Tiptap JSON the editor stores: text, marks, links, paragraphs', () => {
    const link = (href: string) => [{ type: 'bold' }, { type: 'link', attrs: { href, target: '_blank' } }]
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Events ' }, { type: 'text', text: 'are live.', marks: [{ type: 'italic' }] }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'See', marks: link('/events') },
            { type: 'text', text: ' the dates', marks: link('/events') },
            { type: 'hardBreak' },
            { type: 'text', text: 'bad', marks: link('javascript:alert(1)') },
            { type: 'text', text: ' and ' },
            { type: 'text', text: 'evil', marks: link('//evil.com') },
          ],
        },
      ],
    }
    expect(splitBannerText(JSON.stringify(doc))).toEqual([
      { text: 'Events are live. ' },
      { text: 'See the dates', url: '/events' },
      { text: ' bad and evil' },
    ])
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
    const empty = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })
    expect(await serverRender([{ id: 1, text: empty, type: 'info' }])).not.toContain('Announcements')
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
    // WCAG 2.2.2: a pause button while it moves, gone under reduced motion (the stepper instead).
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*aria-label="Pause announcements"[^>]*motion-reduce:hidden/)
  })

  it('shows a single announcement still and centred, without a copy', async () => {
    const html = await serverRender([announcements[0]])
    expect(html).not.toContain('animate-marquee')
    expect(html).not.toMatch(/<ul[^>]*aria-hidden="true"/)
    expect(html.match(/See the dates/g)).toHaveLength(1)
    expect(html).toContain('justify-center')
    expect(html).not.toContain('Pause announcements') // nothing moves
  })

  it('is not rendered when the cookie holds the current announcements; an older hash shows it again', async () => {
    expect(await serverRender(announcements, bannerHash(announcements))).not.toContain('Announcements')
    expect(await serverRender(announcements, bannerHash([announcements[0]]))).toContain('Announcements')
  })
})
