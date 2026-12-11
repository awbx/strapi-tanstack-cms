/**
 * Content shapes the components render, derived from `@cms/strapi-client`
 * (generated from the Strapi schema) and the populate the route queries use.
 * Nothing here is hand-maintained: a field renamed in Strapi, or a relation
 * no longer populated, is a compile error where it is read.
 */
import type { Entity } from '@cms/strapi-client'
import type { globalPopulate } from '@cms/strapi-client/presets'

import type { pageDocumentPopulate } from './documents'

/**
 * An upload file as any populate returns it (the fields `<Image>` reads).
 * `focalPoint` is `{ x, y }` in percent or null (lib/images/focal-point.ts);
 * `updatedAt` versions the AVIF/WebP variants (lib/images/sources.ts).
 */
export type Media = Pick<
  Entity<'plugin::upload.file'>,
  'url' | 'alternativeText' | 'caption' | 'width' | 'height' | 'formats' | 'mime' | 'focalPoint' | 'updatedAt'
>

/** A page with the `pagePopulate` preset and its language versions (the `/` and `/$slug` queries). */
export type Page = Entity<'api::page.page', { populate: typeof pageDocumentPopulate }>

/** A `contentSections` entry: discriminated union on `__component`. */
export type Section = Page['contentSections'][number]
export type SectionComponent = Section['__component']
export type SectionOf<C extends SectionComponent> = Extract<Section, { __component: C }>

/** The global single type with the `globalPopulate` preset (root layout). */
export type Global = Entity<'api::global.global', { populate: typeof globalPopulate }>

// Components that carry no media or relations: their fields are the entity.
// `id` (the component row) is optional so links can be built in code too.
type WithOptionalId<T> = Omit<T, 'id'> & { id?: number }
export type LinkData = WithOptionalId<Entity<'links.link'>>
export type ButtonLinkData = WithOptionalId<Entity<'links.button-link'>>
export type ButtonData = WithOptionalId<Entity<'links.button'>>

/** SEO metadata with its share image (pages, articles, events, global). */
export type Metadata = Omit<Entity<'meta.metadata'>, 'id'> & { shareImage?: Media | null }
