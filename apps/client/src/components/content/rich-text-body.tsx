/**
 * CMS rich text to React elements. The fields hold Tiptap JSON (Strapi's
 * Tiptap editor); a value still in Markdown (a database not migrated yet) is
 * converted the same way first (@cms/shared/rich-text).
 *
 * Only known nodes and marks are rendered, from their text and a few checked
 * attributes: nothing is injected as HTML, links and images keep only
 * http(s), mail, phone or site URLs, a video only embeds
 * youtube-nocookie.com/embed/<id>. Unknown nodes are left out, unknown marks
 * keep their text.
 */
import * as React from 'react'
import {
  YOUTUBE_NODE,
  safeUrl,
  toRichTextDoc,
  youtubeVideoId,
  type RichTextMark,
  type RichTextNode,
} from '@cms/shared/rich-text'
import { useLocalizeHref } from '@/lib/i18n/queries'
import { cn } from '@/lib/utils'
import { isExternalUrl, normalizeStrapiUrl } from '@/lib/utils/url'

/** Class names per element (for containers that style elements one by one rather than by descendant selectors). */
export type RichTextClasses = Partial<
  Record<'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'ul' | 'ol' | 'li' | 'blockquote' | 'pre' | 'code' | 'hr' | 'a' | 'img' | 'figure' | 'figcaption' | 'table' | 'video', string>
>

/** Nesting deeper than this is not rendered (a document is never that deep; a hostile one could be). */
const MAX_DEPTH = 32

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const
type HeadingTag = (typeof HEADING_TAGS)[number]

const ALIGN = { left: 'mr-auto', center: 'mx-auto', right: 'ml-auto' } as const

const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
const int = (value: unknown, min = 1, max = 10_000) => {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : undefined
}

/** The text of a node, for code blocks. */
const textOf = (node: RichTextNode): string =>
  node.type === 'text' ? (node.text ?? '') : node.type === 'hardBreak' ? '\n' : (node.content ?? []).map(textOf).join('')

class Renderer {
  constructor(
    private readonly classes: RichTextClasses,
    /** Site paths in the page's language (/about → /fr/about). */
    private readonly localizeHref: (href: string) => string = (href) => href,
  ) {}

  blocks(nodes: RichTextNode[] | undefined, key: string, depth: number): React.ReactNode[] {
    if (depth > MAX_DEPTH) return []
    return (nodes ?? []).map((node, i) => this.block(node, `${key}.${i}`, depth + 1))
  }

  inline(nodes: RichTextNode[] | undefined, key: string): React.ReactNode[] {
    return (nodes ?? []).map((node, i) => {
      const k = `${key}.${i}`
      if (node.type === 'text') return this.text(node, k)
      if (node.type === 'hardBreak') return <br key={k} />
      return null
    })
  }

  /** A list item or table cell: a lone paragraph's text sits directly inside (tight lists). */
  private cell(node: RichTextNode, key: string, depth: number): React.ReactNode[] {
    const content = node.content ?? []
    if (content.length === 1 && content[0]!.type === 'paragraph') return this.inline(content[0]!.content, key)
    return this.blocks(content, key, depth)
  }

  private text(node: RichTextNode, key: string): React.ReactNode {
    let out: React.ReactNode = node.text ?? ''
    const marks = [...(node.marks ?? [])]
    // The link wraps the other marks.
    marks.sort((a, b) => Number(a.type === 'link') - Number(b.type === 'link'))
    marks.forEach((mark, i) => {
      out = this.mark(mark, out, `${key}.m${i}`)
    })
    return <React.Fragment key={key}>{out}</React.Fragment>
  }

  private mark(mark: RichTextMark, children: React.ReactNode, key: string): React.ReactNode {
    const c = this.classes
    switch (mark.type) {
      case 'bold':
        return <strong key={key} className="font-semibold text-foreground">{children}</strong>
      case 'italic':
        return <em key={key}>{children}</em>
      case 'underline':
        return <u key={key}>{children}</u>
      case 'strike':
        return <s key={key}>{children}</s>
      case 'code':
        return <code key={key} className={c.code}>{children}</code>
      case 'superscript':
        return <sup key={key}>{children}</sup>
      case 'subscript':
        return <sub key={key}>{children}</sub>
      case 'link': {
        const safe = safeUrl(mark.attrs?.href)
        if (!safe) return children
        const href = this.localizeHref(safe)
        const external = isExternalUrl(href)
        return (
          <a key={key} href={href} className={c.a} {...(external && { target: '_blank', rel: 'noopener noreferrer' })}>
            {children}
          </a>
        )
      }
      default:
        return children
    }
  }

  private block(node: RichTextNode, key: string, depth: number): React.ReactNode {
    const c = this.classes
    switch (node.type) {
      case 'paragraph':
        return node.content?.length ? <p key={key} className={c.p}>{this.inline(node.content, key)}</p> : null
      case 'heading': {
        const level = int(node.attrs?.level, 1, 6) ?? 2
        // The editor's "SEO tag" can set the element apart from the visual level.
        const tag = HEADING_TAGS.includes(node.attrs?.tag as HeadingTag) ? (node.attrs!.tag as HeadingTag) : `h${level}` as HeadingTag
        const Tag = tag
        const style = c[`h${Math.min(level, 4)}` as 'h1' | 'h2' | 'h3' | 'h4']
        return node.content?.length ? <Tag key={key} className={style}>{this.inline(node.content, key)}</Tag> : null
      }
      case 'bulletList':
      case 'orderedList': {
        const items = (node.content ?? []).filter((item) => item.type === 'listItem')
        const children = items.map((item, i) => (
          <li key={i} className={c.li}>
            {this.cell(item, `${key}.${i}`, depth)}
          </li>
        ))
        if (node.type === 'bulletList') return <ul key={key} className={c.ul}>{children}</ul>
        const start = int(node.attrs?.start, 0)
        return <ol key={key} className={c.ol} start={start !== undefined && start !== 1 ? start : undefined}>{children}</ol>
      }
      case 'blockquote':
        return <blockquote key={key} className={c.blockquote}>{this.blocks(node.content, key, depth)}</blockquote>
      case 'codeBlock': {
        const language = str(node.attrs?.language)
        return (
          <pre key={key} className={c.pre}>
            <code data-language={language && /^[\w+-]{1,32}$/.test(language) ? language : undefined}>{textOf(node)}</code>
          </pre>
        )
      }
      case 'horizontalRule':
        return <hr key={key} className={c.hr} />
      case 'image':
        return this.image(node, key)
      case 'table':
        return this.table(node, key, depth)
      case YOUTUBE_NODE: {
        const id = youtubeVideoId(node.attrs?.url)
        if (!id) return null
        return (
          <div key={key} className={cn('aspect-video w-full overflow-hidden rounded-2xl bg-muted', c.video)}>
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${id}`}
              title={str(node.attrs?.title) ?? 'YouTube video'}
              className="size-full"
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
        )
      }
      default:
        return null
    }
  }

  private image(node: RichTextNode, key: string): React.ReactNode {
    const c = this.classes
    const src = safeUrl(node.attrs?.src)
    if (!src) return null
    const caption = str(node.attrs?.caption)
    const align = ALIGN[node.attrs?.['data-align'] as keyof typeof ALIGN]
    const width = int(node.attrs?.width)
    const img = (
      <img
        src={normalizeStrapiUrl(src)}
        alt={str(node.attrs?.alt) ?? ''}
        title={str(node.attrs?.title)}
        width={width}
        height={int(node.attrs?.height)}
        loading="lazy"
        className={cn(c.img, width && 'h-auto', width && align)}
        style={width ? { width: `min(100%, ${width}px)` } : undefined}
      />
    )
    if (!caption) return <React.Fragment key={key}>{img}</React.Fragment>
    return (
      <figure key={key} className={c.figure}>
        {img}
        <figcaption className={c.figcaption}>{caption}</figcaption>
      </figure>
    )
  }

  private table(node: RichTextNode, key: string, depth: number): React.ReactNode {
    const rows = (node.content ?? []).filter((row) => row.type === 'tableRow')
    return (
      <div key={key} className="overflow-x-auto">
        <table className={cn('w-full border-collapse text-left text-base', this.classes.table)}>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className="border-b border-border">
                {(row.content ?? []).map((cell, i) => {
                  if (cell.type !== 'tableCell' && cell.type !== 'tableHeader') return null
                  const Cell = cell.type === 'tableHeader' ? 'th' : 'td'
                  return (
                    <Cell
                      key={i}
                      colSpan={int(cell.attrs?.colspan, 2, 1000)}
                      rowSpan={int(cell.attrs?.rowspan, 2, 1000)}
                      className={cn('px-3 py-2 align-top', Cell === 'th' && 'font-semibold text-foreground')}
                    >
                      {this.cell(cell, `${key}.${r}.${i}`, depth)}
                    </Cell>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}

/** A rich-text field's blocks (Tiptap JSON, or Markdown not migrated yet). Nothing when empty. */
export function RichTextBody({ value, classes = {} }: { value: unknown; classes?: RichTextClasses }) {
  const localize = useLocalizeHref()
  const doc = toRichTextDoc(value)
  if (!doc) return null
  return <>{new Renderer(classes, localize).blocks(doc.content, 'b', 0)}</>
}

/**
 * A short rich-text field on one line (the hero's small print): the text and
 * its marks and links; paragraphs separated by line breaks, other blocks
 * left out.
 */
export function RichTextInline({ value, classes = {} }: { value: unknown; classes?: RichTextClasses }) {
  const localize = useLocalizeHref()
  const doc = toRichTextDoc(value)
  if (!doc) return null
  const renderer = new Renderer(classes, localize)
  const paragraphs = doc.content.filter((node) => (node.type === 'paragraph' || node.type === 'heading') && node.content?.length)
  return (
    <>
      {paragraphs.map((node, i) => (
        <React.Fragment key={i}>
          {i > 0 && <br />}
          {renderer.inline(node.content, `i${i}`)}
        </React.Fragment>
      ))}
    </>
  )
}
