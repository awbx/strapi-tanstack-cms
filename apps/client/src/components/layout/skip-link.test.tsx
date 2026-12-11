// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { focusMainContent, MAIN_CONTENT_ID, SkipLink, skipLinkLabel } from './skip-link'

afterEach(cleanup)

describe('skipLinkLabel', () => {
  it('speaks the page language, English otherwise', () => {
    expect(skipLinkLabel('en')).toBe('Skip to content')
    expect(skipLinkLabel('fr')).toBe('Aller au contenu')
    expect(skipLinkLabel('fr-CA')).toBe('Aller au contenu')
    expect(skipLinkLabel('de')).toBe('Skip to content')
    expect(skipLinkLabel(undefined)).toBe('Skip to content')
  })
})

describe('SkipLink', () => {
  it('points at the main content and moves focus there, without a hash in the URL', () => {
    Element.prototype.scrollIntoView = () => undefined
    render(
      <>
        <SkipLink locale="en" />
        <header>
          <a href="/">Home</a>
        </header>
        <main id={MAIN_CONTENT_ID} tabIndex={-1}>
          Content
        </main>
      </>,
    )
    const link = screen.getByRole('link', { name: 'Skip to content' })
    expect(link.getAttribute('href')).toBe(`#${MAIN_CONTENT_ID}`)
    // Hidden until focused, then on screen.
    expect(link.className).toContain('sr-only')
    expect(link.className).toContain('focus:not-sr-only')

    const notPrevented = fireEvent.click(link)
    expect(notPrevented).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('main'))
  })

  it('leaves the plain link alone when the page has no main content', () => {
    render(<SkipLink locale="en" />)
    expect(fireEvent.click(screen.getByRole('link'))).toBe(true)
  })
})

describe('focusMainContent', () => {
  it('makes the main element focusable when it is not', () => {
    Element.prototype.scrollIntoView = () => undefined
    render(<main id={MAIN_CONTENT_ID}>Content</main>)
    expect(focusMainContent()).toBe(true)
    const main = screen.getByRole('main')
    expect(main.getAttribute('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(main)
  })
})
