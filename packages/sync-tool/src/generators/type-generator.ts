/**
 * Generates client-side TypeScript type definitions from Strapi component schemas
 */

import type { ComponentSchema } from "../types.js";

/**
 * Generate client-side TypeScript types file content
 */
export function generateClientTypes(schemas: ComponentSchema[]): string {
  const timestamp = new Date().toISOString();

  const sections: string[] = [];

  // Header
  sections.push(generateHeader(timestamp));

  // Base types
  sections.push(generateBaseTypes());

  // Component interfaces
  const componentInterfaces = schemas.map((schema) =>
    generateComponentInterface(schema)
  );
  sections.push(componentInterfaces.join("\n\n"));

  // Section union type
  const sectionSchemas = schemas.filter((s) => s.isSection);
  if (sectionSchemas.length > 0) {
    sections.push(generateSectionUnionType(sectionSchemas));
  }

  // Response wrapper types
  sections.push(generateResponseTypes());

  return sections.join("\n\n");
}

/**
 * Generate file header
 */
function generateHeader(timestamp: string): string {
  return `/**
 * AUTO-GENERATED FILE - DO NOT EDIT MANUALLY
 * Generated from: strapi/types/generated/components.d.ts
 * Last sync: ${timestamp}
 *
 * This file contains TypeScript type definitions for all Strapi components.
 * These types are used throughout the TanStack Start client for type-safe
 * component rendering and data fetching.
 */`;
}

/**
 * Generate base types used by components
 */
function generateBaseTypes(): string {
  return `/**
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

export type StrapiResponse<T> = StrapiSingleResponse<T> | StrapiCollectionResponse<T>`;
}

/**
 * Generate TypeScript interface for a component
 */
function generateComponentInterface(schema: ComponentSchema): string {
  const { name, strapiId, attributes, displayName, description } = schema;

  const lines: string[] = [];

  // JSDoc comment
  if (displayName || description) {
    lines.push("/**");
    if (displayName) {
      lines.push(` * ${displayName}`);
    }
    if (description && description !== "") {
      lines.push(` * ${description}`);
    }
    lines.push(` * Strapi component: ${strapiId}`);
    lines.push(" */");
  } else {
    lines.push(`/** Strapi component: ${strapiId} */`);
  }

  // Interface declaration
  lines.push(`export interface ${name} {`);

  // __component discriminator
  lines.push(`  __component: '${strapiId}'`);

  // Attributes
  for (const attr of attributes) {
    const optional = !attr.required ? "?" : "";
    const typeStr = attr.type.clientType;

    // Add JSDoc for the attribute if it has a default value
    if (attr.defaultValue) {
      lines.push(`  /** Default: ${attr.defaultValue} */`);
    }

    lines.push(`  ${attr.name}${optional}: ${typeStr}`);
  }

  lines.push("}");

  return lines.join("\n");
}

/**
 * Generate union type for all section components
 */
function generateSectionUnionType(sectionSchemas: ComponentSchema[]): string {
  const lines: string[] = [];

  lines.push("/**");
  lines.push(
    " * Union type of all section components that can be used in dynamic zones"
  );
  lines.push(" */");
  lines.push("export type StrapiSection =");

  const sectionTypes = sectionSchemas.map((s) => `  | ${s.name}`);
  lines.push(sectionTypes.join("\n"));

  return lines.join("\n");
}

/**
 * Generate response wrapper types for common Strapi content types
 * These include Strapi v5 system fields (id, documentId, etc.)
 */
function generateResponseTypes(): string {
  return `/**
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
}`;
}
