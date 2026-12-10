// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CategoryFilter, ListPagination } from './list-controls'

afterEach(cleanup)

const hrefFor = (page: number) => `/articles?page=${page}`

describe('ListPagination', () => {
  it('renders nothing for a single page', () => {
    const { container } = render(<ListPagination page={1} pageCount={1} hrefFor={hrefFor} onSelect={() => {}} />)
    expect(container.innerHTML).toBe('')
  })

  it('shows the first, last and neighbouring pages, with real links', () => {
    render(<ListPagination page={5} pageCount={10} hrefFor={hrefFor} onSelect={() => {}} />)
    const pages = screen.getAllByRole('link', { name: /^Page \d+$/ }).map((a) => a.textContent)
    expect(pages).toEqual(['1', '4', '5', '6', '10'])
    expect(screen.getByRole('link', { name: 'Page 5' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Previous' }).getAttribute('href')).toBe('/articles?page=4')
    expect(screen.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/articles?page=6')
  })

  it('has no previous link on the first page nor next link on the last', () => {
    const { rerender } = render(<ListPagination page={1} pageCount={3} hrefFor={hrefFor} onSelect={() => {}} />)
    expect(screen.queryByRole('link', { name: 'Previous' })).toBeNull()
    rerender(<ListPagination page={3} pageCount={3} hrefFor={hrefFor} onSelect={() => {}} />)
    expect(screen.queryByRole('link', { name: 'Next' })).toBeNull()
  })

  it('navigates client-side on a plain click, and leaves modified clicks to the browser', () => {
    const onSelect = vi.fn()
    render(<ListPagination page={1} pageCount={3} hrefFor={hrefFor} onSelect={onSelect} />)
    const link = screen.getByRole('link', { name: 'Page 2' })
    expect(fireEvent.click(link)).toBe(false) // default prevented
    expect(onSelect).toHaveBeenCalledWith(2)
    onSelect.mockClear()
    // Record whether the link let the click through, then stop jsdom navigating.
    let leftToBrowser = false
    const spy = (event: MouseEvent) => {
      leftToBrowser = !event.defaultPrevented
      event.preventDefault()
    }
    document.addEventListener('click', spy)
    fireEvent.click(link, { metaKey: true })
    document.removeEventListener('click', spy)
    expect(leftToBrowser).toBe(true)
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('CategoryFilter', () => {
  const categories = [
    { name: 'Business', slug: 'business' },
    { name: 'Drafts', slug: null },
  ]

  it('lists "All" and the categories that have a slug, marking the active one', () => {
    const onSelect = vi.fn()
    render(
      <CategoryFilter
        categories={categories}
        value="business"
        hrefFor={(c) => (c ? `/articles?category=${c}` : '/articles')}
        onSelect={onSelect}
      />,
    )
    const links = screen.getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['All', 'Business'])
    expect(links[1]!.getAttribute('aria-current')).toBe('page')
    fireEvent.click(links[0]!)
    expect(onSelect).toHaveBeenCalledWith(null)
  })
})
