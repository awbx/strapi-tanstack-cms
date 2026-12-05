/**
 * Naming conventions shared by the generators.
 */

/**
 * kebab-case to PascalCase: "feature-column" -> "FeatureColumn"
 */
export function toPascalCase(str: string): string {
  return str
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('')
}

/**
 * Component file name: "hero" -> "hero.tsx"
 */
export function getComponentFileName(componentName: string): string {
  return `${componentName}.tsx`
}

/**
 * React component name: "feature-column" -> "FeatureColumn"
 */
export function getReactComponentName(componentName: string): string {
  return toPascalCase(componentName)
}

/**
 * Human label from an attribute or schema name: "readingTime" -> "Reading time",
 * "lead-form-submissions" -> "Lead form submissions"
 */
export function humanize(str: string): string {
  const words = str
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s\-_]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase())
  const sentence = words.join(' ')
  return sentence.charAt(0).toUpperCase() + sentence.slice(1)
}
