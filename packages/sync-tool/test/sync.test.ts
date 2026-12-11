/**
 * cms-sync on the schema.json model: components, categories, sections, and
 * the BlockManager byte for byte against the committed one.
 */
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Model, readModels, sectionUids } from '../src/cms-types/model.js'
import { ROOT } from '../src/cms-types/paths.js'
import { generateComponentContent, generateComponents } from '../src/generators/component-generator.js'
import { generateBlockManagerContent } from '../src/generators/registry-generator.js'
import { componentSchemas } from '../src/types.js'
import { populateOf } from '../src/cms-types/gen-presets.js'

const CLIENT_COMPONENTS = path.join(ROOT, 'apps/client/src/components')

describe('schema.json model', async () => {
  const models = await readModels()

  it('reads content types and components with their info', () => {
    const article = models.find((m) => m.uid === 'api::article.article')
    expect(article).toMatchObject({
      kind: 'collectionType',
      singularName: 'article',
      pluralName: 'articles',
      displayName: 'Article',
      draftAndPublish: true,
    })
    expect(models.find((m) => m.uid === 'api::category.category')?.draftAndPublish).toBe(false)
    expect(models.find((m) => m.uid === 'sections.articles-section')).toMatchObject({
      kind: 'component',
      category: 'sections',
      name: 'articles-section',
      displayName: 'Articles Section',
      description: 'Embeds latest articles in a page',
    })
  })

  it('reads the Tiptap custom field as rich text, and keeps its uid', () => {
    const article = models.find((m) => m.uid === 'api::article.article')!
    expect(article.attributes.content).toMatchObject({ type: 'richtext', customField: 'plugin::tiptap-editor.RichText' })
    expect(models.find((m) => m.uid === 'elements.notification-banner')!.attributes.text.type).toBe('richtext')
    const fields = models.flatMap((m) => Object.values(m.attributes))
    expect(fields.filter((a) => a.type === 'customField')).toEqual([])
  })

  it('sections are the members of the page dynamic zone', () => {
    const page = models.find((m) => m.uid === 'api::page.page')!
    expect([...sectionUids(models)].sort()).toEqual([...page.attributes.contentSections.components!].sort())
    expect(sectionUids(models).size).toBe(14)
  })

  it('a dynamic-zone member outside sections/ is a section; a sections/ component outside it is not', () => {
    const fake: Model[] = [
      ...models.map((m) =>
        m.uid === 'api::page.page'
          ? {
              ...m,
              attributes: {
                ...m.attributes,
                contentSections: { type: 'dynamiczone', components: ['sections.hero', 'elements.logos'] },
              },
            }
          : m,
      ),
    ]
    const sections = componentSchemas(fake).filter((c) => c.isSection).map((c) => c.strapiId)
    expect(sections).toEqual(['elements.logos', 'sections.hero'])
  })

  it('groups components by category', () => {
    const counts: Record<string, number> = {}
    for (const c of componentSchemas(models)) counts[c.category] = (counts[c.category] ?? 0) + 1
    expect(counts).toEqual({ elements: 9, layout: 2, links: 3, meta: 1, sections: 14 })
  })
})

describe('populate presets', async () => {
  const models = await readModels()
  const byUid = new Map(models.map((m) => [m.uid, m]))
  const page = populateOf(byUid.get('api::page.page')!, byUid) as any // eslint-disable-line @typescript-eslint/no-explicit-any

  it("embeds a component's relation to a content type with that type's populate (a shared section's sections)", () => {
    const shared = page.contentSections.on['sections.shared-section'].populate.sharedSection.populate
    expect(Object.keys(shared.sections.on).sort()).toEqual(
      Object.keys(page.contentSections.on).filter((uid) => uid !== 'sections.shared-section').sort(),
    )
    expect(shared.sections.on['sections.hero']).toEqual(page.contentSections.on['sections.hero'])
  })

  it("stops at the type layer's fifth level with `true`", () => {
    const inner = page.contentSections.on['sections.shared-section'].populate.sharedSection.populate.sections.on
    expect(inner['sections.feature-columns-group']).toEqual({ populate: { features: { populate: { icon: true } } } })
    expect(page.contentSections.on['sections.feature-columns-group']).toEqual({ populate: { features: { populate: { icon: { populate: '*' } } } } })
  })

  it('relations of content types stay one level, and nothing is embedded twice (no cycles)', () => {
    const article = populateOf(byUid.get('api::article.article')!, byUid)
    expect(article.category).toBe(true)
    const loop: Model[] = models.map((m) =>
      m.uid === 'api::shared-section.shared-section'
        ? { ...m, attributes: { ...m.attributes, sections: { type: 'dynamiczone', components: ['sections.shared-section'] } } }
        : m,
    )
    const loopByUid = new Map(loop.map((m) => [m.uid, m]))
    const shared = populateOf(loopByUid.get('api::shared-section.shared-section')!, loopByUid) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(shared.sections.on['sections.shared-section']).toEqual({ populate: { sharedSection: true } })
  })
})

describe('generators', async () => {
  const schemas = componentSchemas(await readModels())

  it('BlockManager matches the committed block-manager.tsx byte for byte', async () => {
    const committed = await fs.readFile(path.join(CLIENT_COMPONENTS, 'block-manager.tsx'), 'utf-8')
    expect(generateBlockManagerContent(schemas.filter((s) => s.isSection))).toBe(committed)
  })

  it('imports a section from its own category folder', () => {
    const logos = { ...schemas.find((s) => s.strapiId === 'elements.logos')!, isSection: true }
    expect(generateBlockManagerContent([logos])).toContain("import { Logos } from './elements/logos'")
  })

  it('a section stub takes SectionOf<uid> and shows its title; other components take Entity<uid>', () => {
    const now = new Date('2026-01-01T00:00:00Z')
    const hero = generateComponentContent(schemas.find((s) => s.strapiId === 'sections.hero')!, now)
    expect(hero).toContain("import type { SectionOf } from '@/lib/strapi/types'")
    expect(hero).toContain("export function Hero(props: SectionOf<'sections.hero'>) {")
    // Attributes sorted by name, like Strapi's components.d.ts the stubs used to come from.
    expect(hero).toContain('  const { buttons, description, label, picture, smallTextWithLink, title } = props')
    expect(hero).toContain("// import { ButtonLink } from '@/components/links/button-link'")
    expect(hero).toContain('{title && <h2 className="text-2xl font-bold mb-4">{title}</h2>}')
    expect(hero).toContain(' * Generated: 2026-01-01T00:00:00.000Z')

    const link = generateComponentContent(schemas.find((s) => s.strapiId === 'links.link')!, now)
    expect(link).toContain("export function Link(props: Entity<'links.link'>) {")
    expect(link).toContain('    <div>')
  })

  it('stubs only components that have no file yet', async () => {
    const result = await generateComponents(schemas, CLIENT_COMPONENTS)
    expect(result).toMatchObject({ created: 0, skipped: schemas.length })

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cms-sync-'))
    try {
      const fresh = await generateComponents(schemas, dir)
      expect(fresh.created).toBe(schemas.length)
      expect(await fs.readdir(path.join(dir, 'sections'))).toContain('hero.tsx')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
