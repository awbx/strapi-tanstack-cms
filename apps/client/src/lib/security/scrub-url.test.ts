import { describe, expect, it, vi } from 'vitest'

import { scrubUrlParams } from './scrub-url'

function fakeWindow(href: string) {
  const state = { __TSR_index: 3, key: 'k' }
  const replaceState = vi.fn()
  return { win: { location: { href }, history: { state, replaceState } }, replaceState, state }
}

describe('scrubUrlParams (security audit L2)', () => {
  it('removes the token from the address bar, keeping the rest and the history state', () => {
    const { win, replaceState, state } = fakeWindow('https://site.test/auth/magic-link?token=secret&callbackURL=%2Faccount#x')
    scrubUrlParams(win, ['token'])
    expect(replaceState).toHaveBeenCalledWith(state, '', '/auth/magic-link?callbackURL=%2Faccount#x')
  })

  it('does nothing when the URL has none of them', () => {
    const { win, replaceState } = fakeWindow('https://site.test/auth/reset-password')
    scrubUrlParams(win, ['code'])
    expect(replaceState).not.toHaveBeenCalled()
  })
})
