/**
 * schema.org structured data (JSON-LD) for the `<head>`, from fields the
 * content types already have. A route adds an entry to its `head().meta` with
 * `jsonLd(thing)`; the router renders it as `<script type="application/ld+json">`
 * and escapes `<`, `>` and `&` (so a `</script>` in a title cannot close the
 * tag).
 *
 * Types are local and cover only what is emitted here (no `schema-dts`).
 * Every URL is absolute, from the site's public origin (`SITE_URL`).
 */
import type * as React from 'react'

import { isExternalUrl, normalizeStrapiUrl } from './url'

// ─── Types ──────────────────────────────────────────────────────────────────

type Ref = { '@id': string }

export type ImageObject = { '@type': 'ImageObject'; url: string; width?: number; height?: number; caption?: string }

export type Organization = {
  '@type': 'Organization'
  '@id'?: string
  name: string
  url?: string
  logo?: ImageObject
  sameAs?: string[]
}

export type Person = { '@type': 'Person'; name: string }

export type WebSite = {
  '@type': 'WebSite'
  '@id': string
  name: string
  url: string
  inLanguage?: string
  publisher?: Ref
}

export type Article = {
  '@type': 'Article'
  headline: string
  description?: string
  image?: string[]
  datePublished?: string
  dateModified?: string
  author?: Person | Organization | Ref
  publisher?: Organization | Ref
  inLanguage?: string
  articleSection?: string
  url?: string
  mainEntityOfPage?: { '@type': 'WebPage'; '@id': string }
}

export type Place = { '@type': 'Place'; name: string; address: string }
export type VirtualLocation = { '@type': 'VirtualLocation'; url: string }

type EventStatusType = 'https://schema.org/EventScheduled' | 'https://schema.org/EventCancelled'
type EventAttendanceModeEnumeration =
  | 'https://schema.org/OfflineEventAttendanceMode'
  | 'https://schema.org/OnlineEventAttendanceMode'

export type Event = {
  '@type': 'Event'
  name: string
  description?: string
  startDate: string
  endDate?: string
  eventStatus: EventStatusType
  eventAttendanceMode?: EventAttendanceModeEnumeration
  location?: Place | VirtualLocation
  image?: string[]
  organizer?: Organization | Ref
  offers?: { '@type': 'Offer'; url: string }
  inLanguage?: string
  url?: string
}

export type ListItem = { '@type': 'ListItem'; position: number; name: string; item: string }
export type BreadcrumbList = { '@type': 'BreadcrumbList'; itemListElement: ListItem[] }

export type Thing = Organization | WebSite | Article | Event | BreadcrumbList

/**
 * A `head().meta` entry the router renders as a JSON-LD script. Typed as a
 * meta entry too: the React adapter types `head().meta` as `<meta>` props.
 */
export type JsonLdMeta = React.JSX.IntrinsicElements['meta'] & { 'script:ld+json': { '@context': 'https://schema.org' } & Thing }

export function jsonLd(thing: Thing): JsonLdMeta {
  // Drop undefined fields so the output stays small and stable.
  return { 'script:ld+json': JSON.parse(JSON.stringify({ '@context': 'https://schema.org', ...thing })) }
}

// ─── URLs ───────────────────────────────────────────────────────────────────

/** `url` absolute: a site path is put on `origin`; an absolute URL is kept. */
export function absoluteUrl(url: string, origin: string): string {
  if (isExternalUrl(url)) return url.startsWith('//') ? `https:${url}` : url
  return `${origin.replace(/\/+$/, '')}${url.startsWith('/') ? url : `/${url}`}`
}

/** An upload's public URL, absolute (Strapi's base when it is a path, then the site's origin). */
export function mediaUrl(url: string, origin: string): string {
  return absoluteUrl(normalizeStrapiUrl(url), origin)
}

// ─── Site ───────────────────────────────────────────────────────────────────

/** What every page's structured data needs about the site (from Global). */
export interface SiteInfo {
  /** Public origin, no trailing slash. */
  origin: string
  name: string
  /** The page's language. */
  locale: string
  /** The localized home page path (`/`, `/fr`). */
  homePath: string
  /** Logo URL (navbar logo, else favicon), absolute or a Strapi path. */
  logoUrl?: string | null
  /** Profiles of the organization (social links), when the site has any. */
  sameAs?: string[]
}

export const organizationId = (origin: string) => `${origin}/#organization`
export const webSiteId = (origin: string) => `${origin}/#website`

export function organizationJsonLd(site: SiteInfo): Organization {
  return {
    '@type': 'Organization',
    '@id': organizationId(site.origin),
    name: site.name,
    url: absoluteUrl('/', site.origin),
    logo: site.logoUrl ? { '@type': 'ImageObject', url: mediaUrl(site.logoUrl, site.origin) } : undefined,
    sameAs: site.sameAs?.length ? site.sameAs : undefined,
  }
}

export function webSiteJsonLd(site: SiteInfo): WebSite {
  // No SearchAction: the site has no search page.
  return {
    '@type': 'WebSite',
    '@id': webSiteId(site.origin),
    name: site.name,
    url: absoluteUrl(site.homePath, site.origin),
    inLanguage: site.locale,
    publisher: { '@id': organizationId(site.origin) },
  }
}

/** Organization and WebSite: on every page (root route). */
export function siteJsonLd(site: SiteInfo): JsonLdMeta[] {
  return [jsonLd(organizationJsonLd(site)), jsonLd(webSiteJsonLd(site))]
}

// ─── Article ────────────────────────────────────────────────────────────────

export interface ArticleInput {
  title: string
  excerpt?: string | null
  author?: string | null
  publishedAt?: string | null
  updatedAt?: string | null
  locale?: string | null
  category?: { name?: string | null } | null
  /** Image URLs (share image, cover), absolute or Strapi paths. */
  images?: Array<string | null | undefined>
}

export function articleJsonLd(article: ArticleInput, { url, site }: { url: string; site: SiteInfo }): Article {
  const publisher = organizationJsonLd(site)
  const images = uniqueUrls(article.images, site.origin)
  return {
    '@type': 'Article',
    headline: article.title,
    description: article.excerpt || undefined,
    image: images.length ? images : undefined,
    datePublished: article.publishedAt ?? undefined,
    dateModified: article.updatedAt ?? article.publishedAt ?? undefined,
    author: article.author?.trim() ? { '@type': 'Person', name: article.author.trim() } : { '@id': publisher['@id']! },
    publisher: { '@type': 'Organization', '@id': publisher['@id'], name: publisher.name, logo: publisher.logo },
    inLanguage: article.locale ?? site.locale,
    articleSection: article.category?.name ?? undefined,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  }
}

// ─── Event ──────────────────────────────────────────────────────────────────

export interface EventInput {
  title: string
  excerpt?: string | null
  startDate: string
  endDate?: string | null
  /** A venue or address; a URL means an online event. */
  location?: string | null
  organizer?: string | null
  eventStatus?: string | null
  registrationUrl?: string | null
  locale?: string | null
  images?: Array<string | null | undefined>
}

export function eventJsonLd(event: EventInput, { url, site }: { url: string; site: SiteInfo }): Event {
  const where = event.location?.trim()
  const online = !!where && /^https?:\/\//i.test(where)
  const images = uniqueUrls(event.images, site.origin)
  return {
    '@type': 'Event',
    name: event.title,
    description: event.excerpt || undefined,
    startDate: event.startDate,
    endDate: event.endDate ?? undefined,
    eventStatus: event.eventStatus === 'cancelled' ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
    eventAttendanceMode: where
      ? online
        ? 'https://schema.org/OnlineEventAttendanceMode'
        : 'https://schema.org/OfflineEventAttendanceMode'
      : undefined,
    location: where ? (online ? { '@type': 'VirtualLocation', url: where } : { '@type': 'Place', name: where, address: where }) : undefined,
    image: images.length ? images : undefined,
    organizer: event.organizer?.trim()
      ? { '@type': 'Organization', name: event.organizer.trim() }
      : { '@id': organizationId(site.origin) },
    offers: event.registrationUrl && /^https?:\/\//i.test(event.registrationUrl) ? { '@type': 'Offer', url: event.registrationUrl } : undefined,
    inLanguage: event.locale ?? site.locale,
    url,
  }
}

// ─── Breadcrumbs ────────────────────────────────────────────────────────────

/** Crumbs from the home page to the current one: `{ name, path }`, paths localized. */
export function breadcrumbJsonLd(crumbs: Array<{ name: string; path: string }>, origin: string): BreadcrumbList {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path, origin),
    })),
  }
}

function uniqueUrls(urls: Array<string | null | undefined> | undefined, origin: string): string[] {
  return [...new Set((urls ?? []).filter((u): u is string => !!u).map((u) => mediaUrl(u, origin)))]
}
