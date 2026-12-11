// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BlockManager } from '@/components/block-manager'
import type { Section } from '@/lib/strapi/types'

const doc = (text: string) => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

const cta = (placement: number, title: string) =>
  ({
    __component: 'sections.shared-section',
    id: placement,
    sharedSection: {
      id: 7,
      documentId: 'shared-cta',
      name: 'CTA',
      locale: 'en',
      sections: [
        { __component: 'sections.bottom-actions', id: 1, title, buttons: [] },
        { __component: 'sections.rich-text', id: 2, content: doc('Shared small print') },
      ],
    },
  }) as unknown as Section

const own = (id: number, text: string) => ({ __component: 'sections.rich-text', id, content: doc(text) }) as unknown as Section

afterEach(cleanup)

describe('a shared section in a page', () => {
  it("renders its sections inline, in the page's order, with no wrapper", () => {
    const { container } = render(<BlockManager sections={[own(1, 'Before'), cta(10, 'Ready when your team is'), own(2, 'After')]} />)
    expect(screen.getByRole('heading', { name: 'Ready when your team is' })).toBeTruthy()
    const text = container.textContent ?? ''
    expect(text.indexOf('Before')).toBeLessThan(text.indexOf('Ready when your team is'))
    expect(text.indexOf('Shared small print')).toBeLessThan(text.indexOf('After'))
    // Each section is a top-level <section> of the page: the shared ones too.
    expect(container.children.length).toBe(4)
  })

  it('placed twice on a page, renders twice without duplicate keys', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<BlockManager sections={[cta(10, 'Twice'), cta(11, 'Twice')]} />)
    expect(screen.getAllByRole('heading', { name: 'Twice' })).toHaveLength(2)
    expect(error.mock.calls.flat().join(' ')).not.toMatch(/same key/)
    error.mockRestore()
  })

  it('renders nothing without a version in the locale or status (no relation)', () => {
    const missing = { __component: 'sections.shared-section', id: 3, sharedSection: null } as unknown as Section
    const { container } = render(<BlockManager sections={[missing]} />)
    expect(container.innerHTML).toBe('')
  })
})
