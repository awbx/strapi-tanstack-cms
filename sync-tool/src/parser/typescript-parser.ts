/**
 * TypeScript AST parser for Strapi component definitions
 * Parses strapi/types/generated/components.d.ts and extracts component metadata
 */

import * as ts from 'typescript'
import type { ComponentSchema, AttributeDefinition, TypeInfo } from '../types.js'
import {
  parseInterfaceName,
  buildStrapiId,
} from '../utils/naming.js'

/**
 * Parse the Strapi components.d.ts file and extract all component schemas
 */
export function parseComponentsFile(filePath: string): ComponentSchema[] {
  // Create a TypeScript program
  const program = ts.createProgram([filePath], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  })

  const sourceFile = program.getSourceFile(filePath)
  if (!sourceFile) {
    throw new Error(`Could not read file: ${filePath}`)
  }

  const components: ComponentSchema[] = []

  // Visit all nodes in the AST
  ts.forEachChild(sourceFile, (node) => {
    if (ts.isInterfaceDeclaration(node)) {
      const component = parseInterfaceDeclaration(node, sourceFile)
      if (component) {
        components.push(component)
      }
    }
  })

  return components
}

/**
 * Parse an interface declaration that extends Struct.ComponentSchema
 */
function parseInterfaceDeclaration(
  node: ts.InterfaceDeclaration,
  sourceFile: ts.SourceFile
): ComponentSchema | null {
  const interfaceName = node.name.text

  // Check if it extends Struct.ComponentSchema
  if (!extendsComponentSchema(node, sourceFile)) {
    return null
  }

  // Parse the interface name to extract category and component name
  const { category, componentName } = parseInterfaceName(interfaceName)
  const strapiId = buildStrapiId(category, componentName)

  // Extract info from the 'info' property
  let displayName: string | undefined
  let description: string | undefined

  // Extract attributes
  const attributes: AttributeDefinition[] = []

  // Find the 'info' and 'attributes' members
  node.members.forEach((member) => {
    if (ts.isPropertySignature(member) && member.name) {
      const memberName = member.name.getText(sourceFile)

      if (memberName === 'info' && member.type && ts.isTypeLiteralNode(member.type)) {
        const info = parseInfoObject(member.type, sourceFile)
        displayName = info.displayName
        description = info.description
      }

      if (memberName === 'attributes' && member.type && ts.isTypeLiteralNode(member.type)) {
        member.type.members.forEach((attrMember) => {
          const attr = parseAttributeMember(attrMember, sourceFile)
          if (attr) {
            attributes.push(attr)
          }
        })
      }
    }
  })

  return {
    name: interfaceName,
    category,
    componentName,
    strapiId,
    attributes,
    isSection: category === 'sections',
    displayName,
    description,
  }
}

/**
 * Check if an interface extends Struct.ComponentSchema
 */
function extendsComponentSchema(node: ts.InterfaceDeclaration, sourceFile: ts.SourceFile): boolean {
  if (!node.heritageClauses) return false

  for (const clause of node.heritageClauses) {
    for (const type of clause.types) {
      const text = type.expression.getText(sourceFile)
      if (text === 'Struct.ComponentSchema') {
        return true
      }
    }
  }

  return false
}

/**
 * Parse the 'info' object to extract displayName and description
 */
function parseInfoObject(
  node: ts.TypeLiteralNode,
  sourceFile: ts.SourceFile
): { displayName?: string; description?: string } {
  let displayName: string | undefined
  let description: string | undefined

  node.members.forEach((member) => {
    if (ts.isPropertySignature(member) && member.name) {
      const name = member.name.getText(sourceFile)

      if (name === 'displayName' && member.type && ts.isLiteralTypeNode(member.type)) {
        const literal = member.type.literal
        if (ts.isStringLiteral(literal)) {
          displayName = literal.text
        }
      }

      if (name === 'description' && member.type && ts.isLiteralTypeNode(member.type)) {
        const literal = member.type.literal
        if (ts.isStringLiteral(literal)) {
          description = literal.text
        }
      }
    }
  })

  return { displayName, description }
}

/**
 * Parse an attribute member from the attributes object
 */
function parseAttributeMember(
  member: ts.TypeElement,
  sourceFile: ts.SourceFile
): AttributeDefinition | null {
  if (!ts.isPropertySignature(member) || !member.name || !member.type) {
    return null
  }

  const name = member.name.getText(sourceFile)
  const typeInfo = parseAttributeType(member.type, sourceFile)

  return {
    name,
    type: typeInfo.type,
    required: typeInfo.required,
    repeatable: typeInfo.repeatable,
    defaultValue: typeInfo.defaultValue,
  }
}

/**
 * Parse the type of an attribute
 */
function parseAttributeType(
  typeNode: ts.TypeNode,
  sourceFile: ts.SourceFile
): {
  type: TypeInfo
  required: boolean
  repeatable: boolean
  defaultValue?: string
} {
  const rawType = typeNode.getText(sourceFile)
  let required = false
  let repeatable = false
  let defaultValue: string | undefined

  // Handle intersection types (Type & Required & DefaultTo<...>)
  if (ts.isIntersectionTypeNode(typeNode)) {
    for (const type of typeNode.types) {
      const typeText = type.getText(sourceFile)

      if (typeText.includes('Schema.Attribute.Required')) {
        required = true
      }

      if (typeText.startsWith('Schema.Attribute.DefaultTo<')) {
        const match = typeText.match(/DefaultTo<(.+)>/)
        if (match) {
          defaultValue = match[1]
        }
      }
    }

    // Get the base type (first type in intersection)
    const baseType = typeNode.types[0]
    return {
      type: mapStrapiTypeToClientType(baseType.getText(sourceFile)),
      required,
      repeatable,
      defaultValue,
    }
  }

  return {
    type: mapStrapiTypeToClientType(rawType),
    required,
    repeatable,
    defaultValue,
  }
}

/**
 * Map Strapi Schema.Attribute types to client-side TypeScript types
 */
function mapStrapiTypeToClientType(strapiType: string): TypeInfo {
  const raw = strapiType

  // Media types
  if (strapiType.includes('Schema.Attribute.Media')) {
    return {
      raw,
      clientType: 'StrapiMedia',
      isMedia: true,
      isComponent: false,
      isRichText: false,
      isEnumeration: false,
    }
  }

  // Rich text
  if (strapiType.includes('Schema.Attribute.RichText')) {
    return {
      raw,
      clientType: 'StrapiRichText',
      isMedia: false,
      isComponent: false,
      isRichText: true,
      isEnumeration: false,
    }
  }

  // Component reference
  const componentMatch = strapiType.match(/Schema\.Attribute\.Component<'([^']+)',\s*(true|false)>/)
  if (componentMatch) {
    const [, componentId, isRepeatable] = componentMatch
    const componentTypeName = componentId
      .split('.')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()))
      .join('')

    const clientType = isRepeatable === 'true' ? `${componentTypeName}[]` : componentTypeName

    return {
      raw,
      clientType,
      isMedia: false,
      isComponent: true,
      isRichText: false,
      isEnumeration: false,
      componentRef: componentId,
    }
  }

  // Enumeration
  const enumMatch = strapiType.match(/Schema\.Attribute\.Enumeration<\[([^\]]+)\]>/)
  if (enumMatch) {
    const enumValuesStr = enumMatch[1]
    const enumValues = enumValuesStr
      .split(',')
      .map((v) => v.trim().replace(/['"]/g, ''))

    const clientType = enumValuesStr.split(',').map((v) => v.trim()).join(' | ')

    return {
      raw,
      clientType,
      isMedia: false,
      isComponent: false,
      isRichText: false,
      isEnumeration: true,
      enumValues,
    }
  }

  // Primitive types
  const typeMapping: Record<string, string> = {
    'Schema.Attribute.String': 'string',
    'Schema.Attribute.Text': 'string',
    'Schema.Attribute.Email': 'string',
    'Schema.Attribute.Integer': 'number',
    'Schema.Attribute.BigInteger': 'number',
    'Schema.Attribute.Float': 'number',
    'Schema.Attribute.Decimal': 'number',
    'Schema.Attribute.Boolean': 'boolean',
    'Schema.Attribute.Date': 'string',
    'Schema.Attribute.Time': 'string',
    'Schema.Attribute.DateTime': 'string',
    'Schema.Attribute.Timestamp': 'string',
    'Schema.Attribute.JSON': 'any',
    'Schema.Attribute.UID': 'string',
  }

  for (const [strapiTypeKey, clientTypeValue] of Object.entries(typeMapping)) {
    if (strapiType.includes(strapiTypeKey)) {
      return {
        raw,
        clientType: clientTypeValue,
        isMedia: false,
        isComponent: false,
        isRichText: false,
        isEnumeration: false,
      }
    }
  }

  // Fallback
  return {
    raw,
    clientType: 'any',
    isMedia: false,
    isComponent: false,
    isRichText: false,
    isEnumeration: false,
  }
}
