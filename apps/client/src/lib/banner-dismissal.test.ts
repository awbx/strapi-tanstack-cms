import { describe, expect, it } from 'vitest'

import { bannerHash, isBannerDismissed, visibleAnnouncements } from './banner-dismissal'

const items = [
  { text: 'Events are live. [See the dates](/events)', type: 'info' },
  { text: 'Plans are 20% off. [Compare](/pricing)', type: 'warning' },
]

describe('visibleAnnouncements', () => {
  it('skips announcements without text', () => {
    expect(visibleAnnouncements([{ text: '', type: 'info' }, { text: '  \n ', type: 'alert' }, { text: null, type: 'info' }, items[0]])).toEqual([items[0]])
    expect(visibleAnnouncements(null)).toEqual([])
    // The single component of the schema before the list.
    expect(visibleAnnouncements(items[0])).toEqual([items[0]])
  })
})

describe('bannerHash', () => {
  it('is stable for the same content, blank items and surrounding spaces aside', () => {
    expect(bannerHash(items)).toBe(bannerHash(structuredClone(items)))
    expect(bannerHash(items)).toBe(bannerHash([{ text: '', type: 'alert' }, { ...items[0], text: ` ${items[0].text} ` }, items[1]]))
    expect(bannerHash(items)).toMatch(/^[0-9a-z]{1,7}$/)
  })

  it('changes when a text, a link, a type, the order or the number of announcements changes', () => {
    const base = bannerHash(items)
    const variants = [
      [{ ...items[0], text: 'Events are live! [See the dates](/events)' }, items[1]],
      [{ ...items[0], text: 'Events are live. [See the dates](/articles)' }, items[1]],
      [{ ...items[0], type: 'alert' }, items[1]],
      [items[1], items[0]],
      [items[0]],
      [...items, { text: 'One more', type: 'info' }],
    ]
    const hashes = variants.map(bannerHash)
    for (const hash of hashes) expect(hash).not.toBe(base)
    expect(new Set(hashes).size).toBe(hashes.length)
  })
})

describe('isBannerDismissed', () => {
  it('only when the cookie holds the current hash', () => {
    expect(isBannerDismissed(bannerHash(items), items)).toBe(true)
    expect(isBannerDismissed(bannerHash([items[0]]), items)).toBe(false)
    expect(isBannerDismissed(null, items)).toBe(false)
    expect(isBannerDismissed('', [])).toBe(false)
  })
})
