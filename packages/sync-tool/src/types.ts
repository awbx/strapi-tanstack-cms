/**
 * The component view `cms-sync` generates from: a component of the schema.json
 * model (`src/cms-types/model.ts`, shared with `pnpm cms-types`).
 */
import { type Attribute, type Model, sectionUids } from './cms-types/model.js'

export interface ComponentSchema {
  /** Strapi component uid: "sections.hero" */
  strapiId: string
  /** Category (the folder under src/components in Strapi and the client): "sections" */
  category: string
  /** File name without extension: "hero" */
  componentName: string
  /** A member of the page's dynamic zone: rendered by the BlockManager */
  isSection: boolean
  displayName?: string
  description?: string
  /** Sorted by name, like Strapi's generated components.d.ts */
  attributes: Array<{ name: string } & Attribute>
}

export function componentSchemas(models: Model[]): ComponentSchema[] {
  const sections = sectionUids(models)
  return models
    .filter((m) => m.kind === 'component')
    .map((m) => ({
      strapiId: m.uid,
      category: m.category!,
      componentName: m.name,
      isSection: sections.has(m.uid),
      displayName: m.displayName,
      description: m.description,
      attributes: Object.entries(m.attributes)
        .map(([name, attr]) => ({ name, ...attr }))
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    }))
}
