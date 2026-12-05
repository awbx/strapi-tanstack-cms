/**
 * Generates the BlockManager: an exhaustive switch over the page's
 * `contentSections` union (`Section` from apps/client/src/lib/strapi/types.ts,
 * derived from @cms/strapi-client and pagePopulate).
 */

import * as fs from 'fs/promises'
import type { ComponentSchema } from '../types.js'
import { getReactComponentName } from '../utils/naming.js'

export async function generateBlockManager(
  schemas: ComponentSchema[],
  outputPath: string
): Promise<void> {
  const sectionSchemas = schemas.filter((s) => s.isSection)

  if (sectionSchemas.length === 0) {
    console.warn('⚠️  No section components found, skipping BlockManager generation')
    return
  }

  await fs.writeFile(outputPath, generateBlockManagerContent(sectionSchemas), 'utf-8')
  console.log(`✅ Generated BlockManager: ${outputPath}`)
}

export function generateBlockManagerContent(sectionSchemas: ComponentSchema[]): string {
  const sorted = [...sectionSchemas].sort((a, b) => a.strapiId.localeCompare(b.strapiId))
  const lines: string[] = []

  lines.push('/**')
  lines.push(" * Renders a page's `contentSections` dynamic zone.")
  lines.push(' *')
  lines.push(' * `Section` is the union `pagePopulate` narrows to (discriminated on')
  lines.push(' * `__component`), so the switch is exhaustive: a new section type in Strapi')
  lines.push(' * (after `pnpm cms-types`) is a compile error here until it is rendered.')
  lines.push(' */')
  lines.push("import type { Section } from '@/lib/strapi/types'")
  lines.push('')
  for (const schema of sorted) {
    lines.push(`import { ${getReactComponentName(schema.componentName)} } from './${schema.category}/${schema.componentName}'`)
  }
  lines.push('')
  lines.push('export function renderSection(section: Section, key: string) {')
  lines.push('  switch (section.__component) {')
  for (const schema of sorted) {
    lines.push(`    case '${schema.strapiId}':`)
    lines.push(`      return <${getReactComponentName(schema.componentName)} key={key} {...section} />`)
  }
  lines.push('    default:')
  lines.push('      return unknownSection(section)')
  lines.push('  }')
  lines.push('}')
  lines.push('')
  lines.push('/** Compile-time exhaustiveness; at run time (stale client, newer Strapi) render nothing. */')
  lines.push('function unknownSection(section: never): null {')
  lines.push('  console.warn(`Unknown section type: ${(section as { __component?: string }).__component}`)')
  lines.push('  return null')
  lines.push('}')
  lines.push('')
  lines.push('export function BlockManager({ sections }: { sections: ReadonlyArray<Section> }) {')
  lines.push('  if (sections.length === 0) return null')
  lines.push('  return <>{sections.map((section) => renderSection(section, `${section.__component}_${section.id}`))}</>')
  lines.push('}')
  lines.push('')

  return lines.join('\n')
}
