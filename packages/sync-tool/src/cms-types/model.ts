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
  localized: boolean;
  attributes: Record<string, Attribute>;
}

export async function readModels(): Promise<Model[]> {
  const models: Model[] = [];

  const ctFiles = (await glob("src/api/*/content-types/*/schema.json", { cwd: STRAPI_DIR })).sort();
  for (const file of ctFiles) {
    const json = JSON.parse(await fs.readFile(path.join(STRAPI_DIR, file), "utf-8"));
    const [, , apiName, , ctName] = file.split("/");
    const singular = json.info.singularName;
    models.push({
      uid: `api::${apiName}.${ctName}`,
      kind: json.kind,
      name: singular,
      singularName: singular,
      pluralName: json.info.pluralName,
      localized: Boolean(json.pluginOptions?.i18n?.localized),
      attributes: json.attributes,
    });
  }

  const compFiles = (await glob("src/components/*/*.json", { cwd: STRAPI_DIR })).sort();
  for (const file of compFiles) {
    const json = JSON.parse(await fs.readFile(path.join(STRAPI_DIR, file), "utf-8"));
    const category = path.basename(path.dirname(file));
    const name = path.basename(file, ".json");
    models.push({
      uid: `${category}.${name}`,
      kind: "component",
      name,
      category,
      localized: false,
      attributes: json.attributes,
    });
  }

  return models;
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
