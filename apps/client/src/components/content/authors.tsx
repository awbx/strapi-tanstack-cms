/**
 * Authors on the site: the byline (avatars and names, each linking to the
 * author's page), the author box at the end of an article, and the avatar
 * they share.
 */
import { useT } from '@/lib/i18n/use-t'
import { Link } from '@tanstack/react-router'
import type * as React from 'react'

import { cn } from '@/lib/utils'
import { normalizeStrapiUrl } from '@/lib/utils/url'

import { Prose } from './prose'

export interface AvatarMedia {
  url: string
  alternativeText?: string | null
  /** Strapi's resized versions: the thumbnail is enough for an avatar. */
  formats?: unknown
}

/** An author as a card's byline needs it. */
export interface AuthorSummary {
  name: string
  slug: string | null
  avatar?: AvatarMedia | null
}

/** An author with what the box at the end of an article shows. */
export interface AuthorProfile extends AuthorSummary {
  role?: string | null
  /** Tiptap JSON. */
  bio?: string | null
  socialLinks?: ReadonlyArray<{ url: string; text: string; newTab?: boolean | null }> | null
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')

function thumbnailUrl(avatar: AvatarMedia): string {
  const formats = avatar.formats as { thumbnail?: { url?: string } } | null | undefined
  return normalizeStrapiUrl(formats?.thumbnail?.url ?? avatar.url)
}

/** A round photo, or the initials on the accent tone when there is none. Decorative: the name is always next to it. */
export function AuthorAvatar({ author, className }: { author: AuthorSummary; className?: string }) {
  if (author.avatar?.url) {
    return (
      <img
        src={thumbnailUrl(author.avatar)}
        alt=""
        loading="lazy"
        className={cn('size-8 shrink-0 rounded-full bg-muted object-cover', className)}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground',
        className,
      )}
    >
      {initials(author.name)}
    </span>
  )
}

/** The author's page link; plain text for an author without a slug. */
function AuthorLink({ author, className, children }: { author: AuthorSummary; className?: string; children: React.ReactNode }) {
  if (!author.slug) return <span className={className}>{children}</span>
  return (
    <Link to="/{-$locale}/authors/$authorSlug" params={{ authorSlug: author.slug }} className={className}>
      {children}
    </Link>
  )
}

/**
 * "Maya Okafor and Lucas Ferreira", with their avatars. On a card it sits
 * above the card's stretched link (`relative z-10`), so each name opens the
 * author's page rather than the article.
 */
export function AuthorByline({
  authors,
  className,
  label = 'Written by',
}: {
  authors: ReadonlyArray<AuthorSummary> | null | undefined
  className?: string
  /** Read by screen readers before the names. */
  label?: string
}) {
  const list = (authors ?? []).filter((author) => author.name)
  if (list.length === 0) return null
  return (
    <p className={cn('relative z-10 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm', className)}>
      <span className="sr-only">{label} </span>
      {list.map((author, i) => (
        <AuthorLink
          key={author.slug ?? `${author.name}-${i}`}
          author={author}
          className="inline-flex items-center gap-2 rounded-full font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <AuthorAvatar author={author} />
          <span data-testid="author-name">{author.name}</span>
        </AuthorLink>
      ))}
    </p>
  )
}

/** "About the author": one box per author at the end of an article. */
export function AuthorBox({ authors, className }: { authors: ReadonlyArray<AuthorProfile> | null | undefined; className?: string }) {
  const list = (authors ?? []).filter((author) => author.name)
  if (list.length === 0) return null
  return (
    <section aria-labelledby="about-the-author" className={cn('mt-16', className)}>
      <h2 id="about-the-author" className="sr-only">
        {list.length === 1 ? 'About the author' : 'About the authors'}
      </h2>
      <div className="space-y-6">
        {list.map((author, i) => (
          <div key={author.slug ?? `${author.name}-${i}`} className="flex flex-col gap-5 rounded-2xl bg-muted/60 p-6 sm:flex-row sm:p-8">
            <AuthorAvatar author={author} className="size-16 text-lg" />
            <div className="min-w-0">
              <p className="text-lg font-semibold">
                <AuthorLink author={author} className="underline-offset-4 outline-none hover:underline focus-visible:underline">
                  {author.name}
                </AuthorLink>
              </p>
              {author.role && <p className="text-sm text-muted-foreground">{author.role}</p>}
              {author.bio && <Prose source={author.bio} className="mt-3 text-base leading-relaxed" />}
              <AuthorLinks author={author} className="mt-4" />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/** The author's profiles elsewhere (social links), plus their page on the site when `withPage`. */
export function AuthorLinks({ author, className, withPage = true }: { author: AuthorProfile; className?: string; withPage?: boolean }) {
  const t = useT()
  const links = (author.socialLinks ?? []).filter((link) => link.url && link.text)
  if (links.length === 0 && !(withPage && author.slug)) return null
  const linkClass = 'font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:underline'
  return (
    <ul className={cn('flex flex-wrap gap-x-5 gap-y-2 text-sm', className)}>
      {withPage && author.slug && (
        <li>
          <AuthorLink author={author} className={linkClass}>
            {t('taxonomy.allArticlesBy', { name: author.name })}
          </AuthorLink>
        </li>
      )}
      {links.map((link) => (
        <li key={link.url}>
          <a
            href={link.url}
            rel={link.newTab ? 'me noopener noreferrer' : 'me'}
            target={link.newTab ? '_blank' : undefined}
            className={linkClass}
          >
            {link.text}
          </a>
        </li>
      ))}
    </ul>
  )
}
