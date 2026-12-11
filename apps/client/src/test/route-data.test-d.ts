/**
 * Type tests: the route query factories narrow to what they populate, and
 * the block manager is exhaustive over the page dynamic zone.
 */
import type { ComponentUID, ContentTypes } from '@cms/strapi-client'
import { describe, expectTypeOf, test } from 'vitest'

import { renderSection } from '@/components/block-manager'
import type { Global, Page, Section, SectionComponent, SectionOf } from '@/lib/strapi/types'
import { categoryQueries, globalQueries, pageQueries } from '@/routes/-queries'
import { articleQueries } from '@/routes/articles/-queries'
import { eventQueries } from '@/routes/events/-queries'

type DataOf<O extends { queryFn: (...args: never[]) => unknown }> = Awaited<ReturnType<O['queryFn']>>

type ArticleList = DataOf<ReturnType<typeof articleQueries.list>>
type ArticleDetail = DataOf<ReturnType<typeof articleQueries.bySlug>>
type EventList = DataOf<ReturnType<typeof eventQueries.list>>

describe('article routes', () => {
  test('list cards: picked fields, cover and category (name, slug) only', () => {
    const article = {} as ArticleList['data'][number]
    expectTypeOf(article.title).toEqualTypeOf<string>()
    expectTypeOf(article.coverImage).toMatchTypeOf<{ url: string } | null>()
    expectTypeOf(article.category).toEqualTypeOf<{
      id: number
      documentId: string
      name: string
      slug: string | null
    } | null>()
    // @ts-expect-error content is not in the list's fields
    article.content
    // @ts-expect-error metadata is not populated for the list
    article.metadata
    expectTypeOf<ArticleList['meta']['pagination']['pageCount']>().toEqualTypeOf<number>()
  })

  test('detail: articlePopulate, but the category relation stays one level deep', () => {
    const article = {} as ArticleDetail['data'][number]
    expectTypeOf(article.content).toEqualTypeOf<string | null>()
    expectTypeOf(article.metadata!.shareImage).toMatchTypeOf<{ url: string } | null>()
    expectTypeOf(article.category!.name).toEqualTypeOf<string>()
    // @ts-expect-error category.articles is not populated
    article.category!.articles
    // Its language versions: slug and locale only.
    expectTypeOf<(typeof article.localizations)[number]>().toEqualTypeOf<{ id: number; documentId: string; slug: string | null; locale: string }>()
  })
})

describe('event routes', () => {
  test('list cards do not carry the description', () => {
    const event = {} as EventList['data'][number]
    expectTypeOf(event.eventStatus).toEqualTypeOf<'upcoming' | 'ongoing' | 'past' | 'cancelled'>()
    // @ts-expect-error description is not in the list's fields
    event.description
  })
})

describe('layout and pages', () => {
  test('the page factory returns the Page the sections are typed from', () => {
    expectTypeOf<DataOf<ReturnType<typeof pageQueries.bySlug>>['data'][number]>().toEqualTypeOf<Page>()
  })

  test('the global factory returns Global', () => {
    expectTypeOf<DataOf<ReturnType<typeof globalQueries.settings>>['data']>().toEqualTypeOf<Global>()
  })

  test('categories: fields only', () => {
    type Category = DataOf<ReturnType<typeof categoryQueries.list>>['data'][number]
    expectTypeOf<Category>().toEqualTypeOf<{ id: number; documentId: string; name: string; slug: string | null }>()
  })
})

describe('block manager', () => {
  test('pagePopulate covers every member of the contentSections dynamic zone', () => {
    type ZoneMembers = ContentTypes['api::page.page']['relations']['contentSections']['target']
    expectTypeOf<SectionComponent>().toEqualTypeOf<ZoneMembers>()
    expectTypeOf<SectionComponent>().toEqualTypeOf<Extract<ComponentUID, `sections.${string}`>>()
  })

  test('renderSection takes every section', () => {
    expectTypeOf(renderSection).parameter(0).toEqualTypeOf<Section>()
  })

  test('a switch that misses a section type does not compile', () => {
    const assertNever = (value: never) => value
    const missesPricing = (section: Section) => {
      switch (section.__component) {
        case 'sections.articles-section':
        case 'sections.bottom-actions':
        case 'sections.contact-form':
        case 'sections.events-section':
        case 'sections.feature-columns-group':
        case 'sections.feature-rows-group':
        case 'sections.hero':
        case 'sections.large-video':
        case 'sections.lead-form':
        case 'sections.rich-text':
        case 'sections.testimonials-group':
          return null
        default:
          // @ts-expect-error sections.pricing is not handled
          return assertNever(section)
      }
    }
    void missesPricing
  })

  test("a shared section's sections are page sections, populated with the page, and never a shared section", () => {
    type Inner = NonNullable<SectionOf<'sections.shared-section'>['sharedSection']>['sections'][number]
    expectTypeOf<Inner>().toMatchTypeOf<Section>()
    // The form block is a page section only (not offered in shared sections).
    expectTypeOf<Inner['__component']>().toEqualTypeOf<Exclude<SectionComponent, 'sections.shared-section' | 'sections.form'>>()
    const inner = {} as Inner
    if (inner.__component === 'sections.hero') expectTypeOf(inner.picture).toMatchTypeOf<{ url: string } | null>()
  })

  test('each member is narrowed by its own populate', () => {
    const section = {} as Section
    if (section.__component === 'sections.hero') {
      expectTypeOf(section.picture).toMatchTypeOf<{ url: string } | null>()
      // @ts-expect-error plans belong to sections.pricing
      section.plans
    }
  })
})
