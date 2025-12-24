/**
 * Core types used throughout the sync tool
 */

export interface ComponentSchema {
  /** Interface name (e.g., "SectionsHero") */
  name: string
  /** Category (e.g., "sections") */
  category: string
  /** Component name in kebab-case (e.g., "hero") */
  componentName: string
  /** Strapi component ID (e.g., "sections.hero") */
  strapiId: string
  /** Component attributes */
  attributes: AttributeDefinition[]
  /** True if this is a section component */
  isSection: boolean
  /** Display name from Strapi */
  displayName?: string
  /** Description from Strapi */
  description?: string
}

export interface AttributeDefinition {
  /** Attribute name */
  name: string
  /** Type information */
  type: TypeInfo
  /** Whether the attribute is required */
  required: boolean
  /** Whether the attribute is repeatable (array) */
  repeatable: boolean
  /** Default value if any */
  defaultValue?: string
}

export interface TypeInfo {
  /** The raw Strapi type string */
  raw: string
  /** The client-side TypeScript type */
  clientType: string
  /** Whether this is a media field */
  isMedia: boolean
  /** Whether this is a component reference */
  isComponent: boolean
  /** Whether this is rich text */
  isRichText: boolean
  /** Whether this is an enumeration */
  isEnumeration: boolean
  /** For component types, the referenced component ID */
  componentRef?: string
  /** For enumerations, the possible values */
  enumValues?: string[]
}
