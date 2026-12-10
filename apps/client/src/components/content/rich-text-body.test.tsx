// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { LocalizeHrefContext, localizerFor } from '@/lib/i18n/queries'

import { RichTextBody, RichTextInline } from './rich-text-body'

afterEach(cleanup)

const text = (value: string, marks?: unknown[]) => ({ type: 'text', text: value, ...(marks && { marks }) })
const p = (...content: unknown[]) => ({ type: 'paragraph', content })
const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content })

const renderDoc = (...content: unknown[]) => render(<RichTextBody value={doc(...content)} />).container

describe('RichTextBody (Tiptap JSON)', () => {
  it('renders headings, using the SEO tag when set', () => {
    renderDoc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Two')] },
      { type: 'heading', attrs: { level: 3, tag: 'h2' }, content: [text('Looks three')] },
      { type: 'heading', attrs: { level: 4, tag: 'script' }, content: [text('Four')] },
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Two' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Looks three' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 4, name: 'Four' })).toBeTruthy()
  })

  it('renders paragraphs with marks and hard breaks, skipping empty paragraphs', () => {
    const container = renderDoc(
      p(
        text('b', [{ type: 'bold' }]),
        text('i', [{ type: 'italic' }]),
        text('u', [{ type: 'underline' }]),
        text('s', [{ type: 'strike' }]),
        text('c', [{ type: 'code' }]),
        text('sup', [{ type: 'superscript' }]),
        text('sub', [{ type: 'subscript' }]),
        { type: 'hardBreak' },
        text('colored', [{ type: 'textStyle', attrs: { color: 'tomato' } }]),
      ),
      { type: 'paragraph' },
    )
    expect(container.querySelectorAll('p')).toHaveLength(1)
    expect(screen.getByText('b').tagName).toBe('STRONG')
    expect(screen.getByText('i').tagName).toBe('EM')
    expect(screen.getByText('u').tagName).toBe('U')
    expect(screen.getByText('s').tagName).toBe('S')
    expect(screen.getByText('c').tagName).toBe('CODE')
    expect(screen.getByText('sup').tagName).toBe('SUP')
    expect(screen.getByText('sub').tagName).toBe('SUB')
    expect(container.querySelector('br')).toBeTruthy()
    expect(screen.getByText('colored').tagName).toBe('P') // unknown mark: text only
    expect(container.innerHTML).not.toContain('tomato')
  })

  it("keeps site links in the page's language, but not /api, /auth, /account or /uploads", () => {
    const config = { defaultLocale: 'en', locales: [{ code: 'en', name: 'English' }, { code: 'fr', name: 'French' }] }
    const link = (name: string, href: string) => text(name, [{ type: 'link', attrs: { href } }])
    render(
      <LocalizeHrefContext.Provider value={localizerFor('fr', config)}>
        <RichTextBody
          value={doc(p(link('about', '/about'), link('home', '/'), link('signin', '/auth/sign-in'), link('file', '/uploads/a.pdf'), link('ext', 'https://example.com/a')))}
        />
        <RichTextInline value={doc(p(link('inline', '/pricing')))} />
      </LocalizeHrefContext.Provider>,
    )
    const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href')
    expect(href('about')).toBe('/fr/about')
    expect(href('home')).toBe('/fr')
    expect(href('inline')).toBe('/fr/pricing')
    expect(href('signin')).toBe('/auth/sign-in')
    expect(href('file')).toBe('/uploads/a.pdf')
    expect(href('ext')).toBe('https://example.com/a')
  })

  it('renders links: site links as is, external ones in a new tab, unsafe URLs as text', () => {
    const container = renderDoc(
      p(
        text('site', [{ type: 'link', attrs: { href: '/events', target: '_blank' } }]),
        text(' '),
        text('ext', [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com' } }]),
        text(' '),
        text('js', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]),
        text(' '),
        text('data', [{ type: 'link', attrs: { href: 'data:text/html,<script>alert(1)</script>' } }]),
        text(' '),
        text('proto', [{ type: 'link', attrs: { href: '//evil.com' } }]),
      ),
    )
    const site = screen.getByRole('link', { name: 'site' })
    expect(site.getAttribute('href')).toBe('/events')
    expect(site.getAttribute('target')).toBeNull()
    const ext = screen.getByRole('link', { name: 'ext' })
    expect(ext.getAttribute('target')).toBe('_blank')
    expect(ext.getAttribute('rel')).toBe('noopener noreferrer')
    expect(ext.firstElementChild?.tagName).toBe('STRONG') // the link wraps the other marks
    expect(container.querySelectorAll('a')).toHaveLength(2)
    expect(container.textContent).toContain('js data proto')
  })

  it('renders lists (tight items, start number), quotes, code blocks, rules', () => {
    const item = (s: string) => ({ type: 'listItem', content: [p(text(s))] })
    const container = renderDoc(
      { type: 'bulletList', content: [item('a'), item('b')] },
      { type: 'orderedList', attrs: { start: 3 }, content: [item('c')] },
      { type: 'blockquote', content: [p(text('quoted'))] },
      { type: 'codeBlock', attrs: { language: 'ts' }, content: [text('const x = "<b>"')] },
      { type: 'horizontalRule' },
    )
    expect(container.querySelectorAll('ul > li')).toHaveLength(2)
    expect(screen.getByText('a').tagName).toBe('LI')
    expect(container.querySelector('ol')!.getAttribute('start')).toBe('3')
    expect(screen.getByText('quoted').closest('blockquote')).toBeTruthy()
    const code = container.querySelector('pre > code')!
    expect(code.textContent).toBe('const x = "<b>"')
    expect(code.getAttribute('data-language')).toBe('ts')
    expect(container.querySelector('hr')).toBeTruthy()
    expect(container.querySelector('b')).toBeNull()
  })

  it('renders images from the media library, with caption, and drops unsafe sources', () => {
    const container = renderDoc(
      { type: 'image', attrs: { src: '/uploads/cat.jpg', alt: 'A cat', caption: 'Our cat', width: 400, 'data-align': 'center', 'data-asset-id': 3 } },
      { type: 'image', attrs: { src: 'https://cdn.example.com/dog.jpg', alt: 'A dog' } },
      { type: 'image', attrs: { src: 'javascript:alert(1)', alt: 'bad' } },
      { type: 'image', attrs: { src: 'data:image/svg+xml,<svg onload=alert(1)>', alt: 'svg' } },
    )
    const images = container.querySelectorAll('img')
    expect(images).toHaveLength(2)
    expect(images[0]!.getAttribute('src')).toMatch(/^https?:\/\/.+\/uploads\/cat\.jpg$/)
    expect(images[0]!.getAttribute('alt')).toBe('A cat')
    expect(images[0]!.getAttribute('width')).toBe('400')
    expect(screen.getByText('Our cat').tagName).toBe('FIGCAPTION')
    expect(images[1]!.getAttribute('src')).toBe('https://cdn.example.com/dog.jpg')
  })

  it('renders tables', () => {
    const cell = (type: string, s: string, attrs?: object) => ({ type, attrs, content: [p(text(s))] })
    const container = renderDoc({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'Plan'), cell('tableHeader', 'Price')] },
        { type: 'tableRow', content: [cell('tableCell', 'Team', { colspan: 2, backgroundColor: 'tomato' })] },
      ],
    })
    expect(container.querySelectorAll('th')).toHaveLength(2)
    expect(container.querySelector('td')!.getAttribute('colspan')).toBe('2')
    expect(container.innerHTML).not.toContain('tomato')
  })

  it('embeds YouTube videos from youtube-nocookie.com only', () => {
    const container = renderDoc(
      { type: 'youtube', attrs: { url: 'https://youtu.be/dQw4w9WgXcQ', title: 'Demo' } },
      { type: 'youtube', attrs: { url: 'https://evil.com/watch?v=dQw4w9WgXcQ' } },
    )
    const frames = container.querySelectorAll('iframe')
    expect(frames).toHaveLength(1)
    expect(frames[0]!.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
    expect(frames[0]!.getAttribute('title')).toBe('Demo')
  })

  it('leaves unknown nodes out, and never injects HTML', () => {
    const container = renderDoc(
      { type: 'script', content: [text('alert(1)')] },
      { type: 'html', attrs: { html: '<img src=x onerror=alert(1)>' } },
      p(text('<img src=x onerror="alert(1)">')),
    )
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toBe('<img src=x onerror="alert(1)">')
  })

  it('renders nothing for empty or malformed values', () => {
    for (const value of ['', null, undefined, doc(), JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })]) {
      expect(render(<RichTextBody value={value} />).container.innerHTML).toBe('')
      cleanup()
    }
  })
})

describe('RichTextBody (Markdown not migrated yet)', () => {
  it('renders the Markdown the same way', () => {
    const container = render(<RichTextBody value={'## Title\n\nSome **bold** and a [link](/x).\n\n- one\n- two'} />).container
    expect(screen.getByRole('heading', { level: 2, name: 'Title' })).toBeTruthy()
    expect(screen.getByText('bold').tagName).toBe('STRONG')
    expect(screen.getByRole('link', { name: 'link' }).getAttribute('href')).toBe('/x')
    expect(container.querySelectorAll('li')).toHaveLength(2)
  })

  it('shows malformed JSON as text', () => {
    render(<RichTextBody value={'{"type":"doc", oops'} />)
    expect(screen.getByText('{"type":"doc", oops')).toBeTruthy()
  })
})

describe('RichTextInline', () => {
  it('renders paragraphs on lines, with marks and links, and leaves other blocks out', () => {
    const container = render(
      <RichTextInline
        value={doc(
          p(text('Free trial. '), text('No card', [{ type: 'bold' }])),
          { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('hidden'))] }] },
          p(text('Read '), text('more', [{ type: 'link', attrs: { href: '/more' } }])),
        )}
      />,
    ).container
    expect(container.querySelector('p, ul')).toBeNull()
    expect(container.querySelectorAll('br')).toHaveLength(1)
    expect(screen.getByText('No card').tagName).toBe('STRONG')
    expect(screen.getByRole('link', { name: 'more' }).getAttribute('href')).toBe('/more')
    expect(container.textContent).not.toContain('hidden')
  })
})
