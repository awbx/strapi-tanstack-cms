import { describe, expect, it } from 'vitest'

import { splitBannerText } from './notification-banner'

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
