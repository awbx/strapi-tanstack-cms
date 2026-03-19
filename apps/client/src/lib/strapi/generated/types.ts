/**
 * AUTO-GENERATED FILE - DO NOT EDIT MANUALLY
 * Generated from: strapi/types/generated/components.d.ts
 * Last sync: 2026-03-19T00:29:41.994Z
 *
 * This file contains TypeScript type definitions for all Strapi components.
 * These types are used throughout the TanStack Start client for type-safe
 * component rendering and data fetching.
 */

/**
 * Base Strapi types
 */

export interface StrapiMedia {
  id: number
  url: string
  alternativeText?: string | null
  caption?: string | null
  width?: number | null
  height?: number | null
  formats?: {
    thumbnail?: StrapiImageFormat
    small?: StrapiImageFormat
    medium?: StrapiImageFormat
    large?: StrapiImageFormat
  } | null
  hash: string
  ext: string
  mime: string
  size: number
  previewUrl?: string | null
  provider: string
  createdAt: string
  updatedAt: string
}

export interface StrapiImageFormat {
  url: string
  width: number
  height: number
  size: number
  hash: string
  ext: string
  mime: string
}

export interface StrapiRichText {
  type: string
  children: any[]
  [key: string]: any
}

export interface StrapiPagination {
  page: number
  pageSize: number
  pageCount: number
  total: number
}

export interface StrapiMeta {
  pagination?: StrapiPagination
}

/**
 * Strapi v5 Response Types
 * Note: In v5, data is returned directly without an attributes wrapper
 */
export interface StrapiSingleResponse<T> {
  data: T | null
  meta: StrapiMeta
}

export interface StrapiCollectionResponse<T> {
  data: T[]
  meta: StrapiMeta
}

export type StrapiResponse<T> = StrapiSingleResponse<T> | StrapiCollectionResponse<T>

/**
 * Feature
 * Strapi component: elements.feature
 */
export interface ElementsFeature {
  __component: 'elements.feature'
  name?: string
}

/**
 * Feature column
 * Strapi component: elements.feature-column
 */
export interface ElementsFeatureColumn {
  __component: 'elements.feature-column'
  description?: string
  icon: StrapiMedia
  title: string
}

/**
 * Feature row
 * Strapi component: elements.feature-row
 */
export interface ElementsFeatureRow {
  __component: 'elements.feature-row'
  description?: string
  link?: LinksLink
  media: StrapiMedia
  title: string
}

/**
 * Footer section
 * Strapi component: elements.footer-section
 */
export interface ElementsFooterSection {
  __component: 'elements.footer-section'
  links?: LinksLink[]
  title?: string
}

/**
 * Logos
 * Strapi component: elements.logos
 */
export interface ElementsLogos {
  __component: 'elements.logos'
  logo?: StrapiMedia
  title?: string
}

/**
 * Notification banner
 * Strapi component: elements.notification-banner
 */
export interface ElementsNotificationBanner {
  __component: 'elements.notification-banner'
  text?: StrapiRichText
  type: 'alert' | 'info' | 'warning'
}

/**
 * Pricing plan
 * Strapi component: elements.plan
 */
export interface ElementsPlan {
  __component: 'elements.plan'
  description?: string
  features?: ElementsFeature[]
  isRecommended?: boolean
  name?: string
  price?: number
  pricePeriod?: string
}

/**
 * Testimonial
 * Strapi component: elements.testimonial
 */
export interface ElementsTestimonial {
  __component: 'elements.testimonial'
  authorName?: string
  authorTitle?: string
  link?: string
  logo?: StrapiMedia
  picture?: StrapiMedia
  text?: string
}

/**
 * Footer
 * Strapi component: layout.footer
 */
export interface LayoutFooter {
  __component: 'layout.footer'
  columns?: ElementsFooterSection[]
  logo?: StrapiMedia
  smallText?: string
}

/**
 * Navbar
 * Strapi component: layout.navbar
 */
export interface LayoutNavbar {
  __component: 'layout.navbar'
  button?: LinksButtonLink
  links?: LinksLink[]
  logo: StrapiMedia
}

/**
 * Button
 * Strapi component: links.button
 */
export interface LinksButton {
  __component: 'links.button'
  text?: string
  type?: 'primary' | 'secondary'
}

/**
 * Button link
 * Strapi component: links.button-link
 */
export interface LinksButtonLink {
  __component: 'links.button-link'
  /** Default: false */
  newTab?: boolean
  text?: string
  type?: 'primary' | 'secondary'
  url?: string
}

/**
 * Link
 * Strapi component: links.link
 */
export interface LinksLink {
  __component: 'links.link'
  /** Default: false */
  newTab?: boolean
  text: string
  url: string
}

/**
 * Metadata
 * Strapi component: meta.metadata
 */
export interface MetaMetadata {
  __component: 'meta.metadata'
  metaDescription: string
  metaTitle: string
  shareImage?: StrapiMedia
  /** Default: 'summary' */
  twitterCardType?: any
  twitterUsername?: string
}

/**
 * Articles Section
 * Embeds latest articles in a page
 * Strapi component: sections.articles-section
 */
export interface SectionsArticlesSection {
  __component: 'sections.articles-section'
  /** Default: 3 */
  articlesCount?: number
  description?: string
  title?: string
  viewAllLink?: LinksLink
}

/**
 * Bottom actions
 * Strapi component: sections.bottom-actions
 */
export interface SectionsBottomActions {
  __component: 'sections.bottom-actions'
  buttons?: LinksButtonLink[]
  title?: string
}

/**
 * Events Section
 * Embeds upcoming events in a page
 * Strapi component: sections.events-section
 */
export interface SectionsEventsSection {
  __component: 'sections.events-section'
  description?: string
  /** Default: 3 */
  eventsCount?: number
  title?: string
  /** Default: true */
  upcomingOnly?: boolean
  viewAllLink?: LinksLink
}

/**
 * Feature columns group
 * Strapi component: sections.feature-columns-group
 */
export interface SectionsFeatureColumnsGroup {
  __component: 'sections.feature-columns-group'
  features?: ElementsFeatureColumn[]
}

/**
 * Feaures row group
 * Strapi component: sections.feature-rows-group
 */
export interface SectionsFeatureRowsGroup {
  __component: 'sections.feature-rows-group'
  features?: ElementsFeatureRow[]
}

/**
 * Hero
 * Strapi component: sections.hero
 */
export interface SectionsHero {
  __component: 'sections.hero'
  buttons?: LinksButtonLink[]
  description?: string
  label?: string
  picture?: StrapiMedia
  smallTextWithLink?: StrapiRichText
  title?: string
}

/**
 * Large video
 * Strapi component: sections.large-video
 */
export interface SectionsLargeVideo {
  __component: 'sections.large-video'
  description?: string
  poster?: StrapiMedia
  title?: string
  video: StrapiMedia
}

/**
 * Lead form
 * Strapi component: sections.lead-form
 */
export interface SectionsLeadForm {
  __component: 'sections.lead-form'
  emailPlaceholder?: string
  location?: string
  submitButton?: LinksButton
  title?: string
}

/**
 * Pricing
 * Strapi component: sections.pricing
 */
export interface SectionsPricing {
  __component: 'sections.pricing'
  plans?: ElementsPlan[]
  title?: string
}

/**
 * Rich text
 * Strapi component: sections.rich-text
 */
export interface SectionsRichText {
  __component: 'sections.rich-text'
  content?: StrapiRichText
}

/**
 * Testimonials group
 * Strapi component: sections.testimonials-group
 */
export interface SectionsTestimonialsGroup {
  __component: 'sections.testimonials-group'
  description?: string
  link?: LinksLink
  logos?: ElementsLogos[]
  testimonials?: ElementsTestimonial[]
  title?: string
}

/**
 * Union type of all section components that can be used in dynamic zones
 */
export type StrapiSection =
  | SectionsArticlesSection
  | SectionsBottomActions
  | SectionsEventsSection
  | SectionsFeatureColumnsGroup
  | SectionsFeatureRowsGroup
  | SectionsHero
  | SectionsLargeVideo
  | SectionsLeadForm
  | SectionsPricing
  | SectionsRichText
  | SectionsTestimonialsGroup

/**
 * Page content type (with Strapi v5 system fields)
 */
export interface StrapiPage {
  id: number
  documentId: string
  slug: string
  shortName?: string | null
  metadata: MetaMetadata
  contentSections: StrapiSection[]
  createdAt: string
  updatedAt: string
  publishedAt: string
  locale: string
}

/**
 * Global singleton type (with Strapi v5 system fields)
 */
export interface StrapiGlobal {
  id: number
  documentId: string
  metaTitleSuffix?: string | null
  metadata: MetaMetadata
  favicon?: StrapiMedia | null
  notificationBanner?: ElementsNotificationBanner | null
  navbar: LayoutNavbar
  footer: LayoutFooter
  createdAt: string
  updatedAt: string
  publishedAt: string
  locale: string
}

/**
 * Category content type
 */
export interface StrapiCategory {
  id: number
  documentId: string
  name: string
  slug: string
  description?: string | null
  createdAt: string
  updatedAt: string
  locale: string
}

/**
 * Article content type
 */
export interface StrapiArticle {
  id: number
  documentId: string
  title: string
  slug: string
  excerpt?: string | null
  content?: StrapiRichText[] | null
  coverImage?: StrapiMedia | null
  author?: string | null
  readingTime?: number | null
  category?: StrapiCategory | null
  metadata?: MetaMetadata | null
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  locale: string
}

/**
 * Event content type
 */
export interface StrapiEvent {
  id: number
  documentId: string
  title: string
  slug: string
  excerpt?: string | null
  description?: StrapiRichText[] | null
  coverImage?: StrapiMedia | null
  startDate: string
  endDate?: string | null
  location?: string | null
  registrationUrl?: string | null
  isFeatured: boolean
  eventStatus: 'upcoming' | 'ongoing' | 'past' | 'cancelled'
  organizer?: string | null
  category?: StrapiCategory | null
  metadata?: MetaMetadata | null
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  locale: string
}
/**
 * Navigation item from strapi-plugin-navigation
 * Returned by GET /api/navigation/render/:idOrSlug?type=TREE
 */
export interface NavigationItem {
  id: number
  title: string
  menuAttached: boolean
  path: string
  type: 'INTERNAL' | 'EXTERNAL' | 'WRAPPER'
  uiRouterKey: string
  slug?: string | null
  external: boolean
  related?: {
    contentType: string
    collectionName: string
    id: number
  } | null
  items?: NavigationItem[]
}
