/**
 * Reads the Strapi schema.json files (content types and components): the
 * source of truth for relations, components, dynamic zones and validations,
 * which the OpenAPI output flattens away.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { glob } from "glob";
import { STRAPI_DIR } from "./paths.js";
import type { ContentPath } from "./postprocess-openapi.js";

export interface Attribute {
  type: string;
  required?: boolean;
  private?: boolean;
  unique?: boolean;
  default?: unknown;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  regex?: string;
  enum?: string[];
  multiple?: boolean;
  repeatable?: boolean;
  component?: string;
  components?: string[];
  relation?: string;
  target?: string;
  [key: string]: unknown;
}

export interface Model {
  uid: string;
  kind: "collectionType" | "singleType" | "component";
  /** Short name: `article`, `hero` */
  name: string;
  singularName?: string;
  pluralName?: string;
  /** Component category: `sections` */
  category?: string;
  /** `info.displayName`: `Article`, `Hero` */
  displayName?: string;
  /** `info.description`, when set */
  description?: string;
  localized: boolean;
  /** `options.draftAndPublish` (always false for components) */
  draftAndPublish: boolean;
  attributes: Record<string, Attribute>;
}

/**
 * Custom fields (`"type": "customField"`) the generators know, by the type
 * they are read as. The Tiptap editor stores its JSON document as a string
 * in a text column: a rich-text string, like Strapi's `richtext`.
 * An unknown custom field stays `customField` (typed `unknown`).
 */
export const CUSTOM_FIELD_TYPES: Record<string, string> = {
  "plugin::tiptap-editor.RichText": "richtext",
};

/** `attributes` with known custom fields read as their type (the `customField` uid is kept). */
function resolveCustomFields(attributes: Record<string, Attribute>): Record<string, Attribute> {
  return Object.fromEntries(
    Object.entries(attributes).map(([name, attr]) => {
      const type = attr.type === "customField" && typeof attr.customField === "string" ? CUSTOM_FIELD_TYPES[attr.customField] : undefined;
      return [name, type ? { ...attr, type } : attr];
    }),
  );
}

/** The content type whose dynamic zone the client's BlockManager renders. */
export const PAGE_UID = "api::page.page";

/** Reads every schema.json under `strapiDir` (default: apps/strapi). */
export async function readModels(strapiDir: string = STRAPI_DIR): Promise<Model[]> {
  const models: Model[] = [];

  const ctFiles = (await glob("src/api/*/content-types/*/schema.json", { cwd: strapiDir })).sort();
  for (const file of ctFiles) {
    const json = JSON.parse(await fs.readFile(path.join(strapiDir, file), "utf-8"));
    const [, , apiName, , ctName] = file.split("/");
    const singular = json.info.singularName;
    models.push({
      uid: `api::${apiName}.${ctName}`,
      kind: json.kind,
      name: singular,
      singularName: singular,
      pluralName: json.info.pluralName,
      ...info(json),
      localized: Boolean(json.pluginOptions?.i18n?.localized),
      draftAndPublish: Boolean(json.options?.draftAndPublish),
      attributes: resolveCustomFields(json.attributes),
    });
  }

  const compFiles = (await glob("src/components/*/*.json", { cwd: strapiDir })).sort();
  for (const file of compFiles) {
    const json = JSON.parse(await fs.readFile(path.join(strapiDir, file), "utf-8"));
    const category = path.basename(path.dirname(file));
    const name = path.basename(file, ".json");
    models.push({
      uid: `${category}.${name}`,
      kind: "component",
      name,
      category,
      ...info(json),
      localized: false,
      draftAndPublish: false,
      attributes: resolveCustomFields(json.attributes),
    });
  }

  return models;
}

function info(json: { info?: { displayName?: string; description?: string } }) {
  return {
    displayName: json.info?.displayName || undefined,
    description: json.info?.description || undefined,
  };
}

/**
 * Section components: the members of the page's dynamic zone(s), which is
 * what `Section` (`Page['contentSections'][number]` in the client) can be.
 */
export function sectionUids(models: Model[]): Set<string> {
  const page = models.find((m) => m.uid === PAGE_UID);
  const out = new Set<string>();
  for (const attr of Object.values(page?.attributes ?? {})) {
    if (attr.type === "dynamiczone") for (const uid of attr.components ?? []) out.add(uid);
  }
  return out;
}

export function contentPaths(models: Model[]): ContentPath[] {
  const out: ContentPath[] = [];
  for (const m of models) {
    if (m.kind === "collectionType") {
      out.push({ path: `/${m.pluralName}`, kind: "list" });
      out.push({ path: `/${m.pluralName}/{id}`, kind: "detail" });
    } else if (m.kind === "singleType") {
      out.push({ path: `/${m.singularName}`, kind: "single" });
    }
  }
  return out;
}

export const isPopulatable = (a: Attribute) =>
  a.type === "relation" || a.type === "media" || a.type === "component" || a.type === "dynamiczone";

export const isManyRelation = (a: Attribute) =>
  a.relation === "oneToMany" || a.relation === "manyToMany";

export const isMorph = (a: Attribute) => typeof a.relation === "string" && a.relation.startsWith("morph");

/** `sections.hero` -> `sectionsHero`, `article` -> `article` */
export function camel(input: string): string {
  return input
    .split(/[.\-_]/)
    .filter(Boolean)
    .map((part, i) => (i === 0 ? part : part[0].toUpperCase() + part.slice(1)))
    .join("");
}
