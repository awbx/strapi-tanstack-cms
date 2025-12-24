/**
 * Naming convention utilities for component transformations
 */

/**
 * Convert PascalCase to kebab-case
 * Example: "FeatureColumn" -> "feature-column"
 */
export function toKebabCase(str: string): string {
  return str
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
}

/**
 * Convert kebab-case to PascalCase
 * Example: "feature-column" -> "FeatureColumn"
 */
export function toPascalCase(str: string): string {
  return str
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
}

/**
 * Extract category and component name from interface name
 * Example: "SectionsHero" -> { category: "sections", name: "hero" }
 */
export function parseInterfaceName(interfaceName: string): {
  category: string
  componentName: string
} {
  // Match pattern: [Category][Name]
  // First part is category (lowercase), rest is component name
  const match = interfaceName.match(/^([A-Z][a-z]+)(.+)$/)

  if (!match) {
    throw new Error(`Invalid interface name format: ${interfaceName}`)
  }

  const [, categoryPart, namePart] = match
  const category = categoryPart.toLowerCase()
  const componentName = toKebabCase(namePart)

  return { category, componentName }
}

/**
 * Build Strapi component ID from category and name
 * Example: ("sections", "hero") -> "sections.hero"
 */
export function buildStrapiId(category: string, componentName: string): string {
  return `${category}.${componentName}`
}

/**
 * Get component file name from component name
 * Example: "hero" -> "hero.tsx"
 */
export function getComponentFileName(componentName: string): string {
  return `${componentName}.tsx`
}

/**
 * Get React component name from component name
 * Example: "feature-column" -> "FeatureColumn"
 */
export function getReactComponentName(componentName: string): string {
  return toPascalCase(componentName)
}
