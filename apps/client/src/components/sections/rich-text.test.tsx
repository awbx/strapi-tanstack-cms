// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { RichText } from './rich-text'

afterEach(cleanup)

const section = (content: string) => ({ id: 1, __component: 'sections.rich-text' as const, content })

describe('RichText', () => {
  it('renders Strapi Markdown as elements', () => {
    render(
      <RichText
        {...section(
          '# Get in touch\n\n> A quote\n\nSome **bold** and *italic* and `code`.\n\n## Social\n\n* [Twitter](https://x.com)\n* Mail\n\n1. One\n2. Two\n\n404 Street\n__92210__ City'
        )}
      />
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Get in touch' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Social' })).toBeTruthy()
    expect(screen.getByText('A quote').closest('blockquote')).toBeTruthy()
    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(screen.getByText('italic').tagName).toBe('EM')
    expect(screen.getByText('code').tagName).toBe('CODE')
    expect(screen.getByRole('link', { name: 'Twitter' }).getAttribute('href')).toBe('https://x.com')
    expect(screen.getAllByRole('list')).toHaveLength(2)
    expect(screen.getByText('92210').tagName).toBe('STRONG')
  })

  it('never injects HTML or script URLs', () => {
    const { container } = render(
      <RichText {...section('<img src=x onerror="alert(1)">\n\n[bad](javascript:alert(1))')} />
    )
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<img src=x')
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('bad')
  })

  it('renders nothing without content', () => {
    const { container } = render(<RichText {...section('')} />)
    expect(container.innerHTML).toBe('')
  })
})
