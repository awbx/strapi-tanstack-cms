/**
 * Generates the `ContentTypes` map the populate-aware type layer of
 * @cms/strapi-client is generic over: per UID, the scalar `fields` (what
 * Strapi returns without populate), their `filters` kind, and the populatable
 * `relations` (relations, media, components, dynamic zones).
 */
import { HEADER } from "./header.js";
import { type Attribute, type Model, isManyRelation, isMorph } from "./model.js";
import type { ContentPath } from "./postprocess-openapi.js";

type Json = any;

const STRING_TYPES = new Set(["string", "text", "richtext", "email", "uid", "biginteger"]);
const NUMBER_TYPES = new Set(["integer", "float", "decimal"]);
const DATE_TYPES = new Set(["date", "datetime", "time", "timestamp"]);

interface Field {
  name: string;
  ts: string;
  filter?: "string" | "number" | "date" | "boolean" | "enum";
}

interface Relation {
  name: string;
  type: "relation" | "media" | "component" | "dynamiczone";
  target: string;
  many: boolean;
  required: boolean;
}

interface Entry {
  uid: string;
  kind: string;
  fields: Field[];
  relations: Relation[];
}

const lit = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const key = (s: string) => (/^[A-Za-z_$][\w$]*$/.test(s) ? s : lit(s));

function scalar(name: string, attr: Attribute): Field | undefined {
  if (attr.private || attr.type === "password") return undefined;
  const nullable = !(attr.required || attr.default !== undefined);
  const wrap = (ts: string) => (nullable ? `${ts} | null` : ts);
  if (STRING_TYPES.has(attr.type)) return { name, ts: wrap("string"), filter: "string" };
  if (NUMBER_TYPES.has(attr.type)) return { name, ts: wrap("number"), filter: "number" };
  if (DATE_TYPES.has(attr.type)) return { name, ts: wrap("string"), filter: "date" };
  if (attr.type === "boolean") return { name, ts: wrap("boolean"), filter: "boolean" };
  if (attr.type === "enumeration") {
    return { name, ts: wrap((attr.enum ?? []).map(lit).join(" | ") || "string"), filter: "enum" };
  }
  if (attr.type === "blocks") return { name, ts: wrap("BlocksContent") };
  if (attr.type === "json") return { name, ts: "unknown" };
  return { name, ts: "unknown" };
}

function fromModel(m: Model): Entry {
  const fields: Field[] = [{ name: "id", ts: "number", filter: "number" }];
  const relations: Relation[] = [];
  if (m.kind !== "component") fields.push({ name: "documentId", ts: "string", filter: "string" });

  for (const [name, attr] of Object.entries(m.attributes)) {
    switch (attr.type) {
      case "relation":
        if (isMorph(attr) || !attr.target || attr.private) break;
        relations.push({ name, type: "relation", target: attr.target, many: isManyRelation(attr), required: false });
        break;
      case "media":
        relations.push({ name, type: "media", target: "plugin::upload.file", many: Boolean(attr.multiple), required: Boolean(attr.required) });
        break;
      case "component":
        relations.push({ name, type: "component", target: attr.component!, many: Boolean(attr.repeatable), required: Boolean(attr.required) });
        break;
      case "dynamiczone":
        relations.push({ name, type: "dynamiczone", target: (attr.components ?? []).map(lit).join(" | "), many: true, required: false });
        break;
      default: {
        const field = scalar(name, attr);
        if (field) fields.push(field);
      }
    }
  }

  if (m.kind !== "component") {
    fields.push(
      { name: "createdAt", ts: "string", filter: "date" },
      { name: "updatedAt", ts: "string", filter: "date" },
      { name: "publishedAt", ts: "string | null", filter: "date" },
    );
    if (m.localized) {
      fields.push({ name: "locale", ts: "string", filter: "string" });
      relations.push({ name: "localizations", type: "relation", target: m.uid, many: true, required: false });
    }
  }
  return { uid: m.uid, kind: m.kind, fields, relations };
}

/** Plugin content types (upload file, users) come from the OpenAPI document. */
function fromOpenApi(uid: string, spec: Json): Entry {
  const [plugin, name] = uid.replace(/^plugin::/, "").split(".");
  const pascal = (s: string) => s.split(/[-_]/).map((p) => p[0].toUpperCase() + p.slice(1)).join("");
  const schema = spec.components?.schemas?.[`Plugin${pascal(plugin)}${pascal(name)}Document`];
  const fields: Field[] = [{ name: "id", ts: "number", filter: "number" }];
  if (!schema) return { uid, kind: "collectionType", fields: [...fields, { name: "documentId", ts: "string", filter: "string" }], relations: [] };

  const required = new Set<string>(schema.required ?? []);
  for (const [prop, s] of Object.entries<Json>(schema.properties ?? {})) {
    if (prop === "id") continue;
    const description: string = s.description ?? "";
    if (s.$ref || !description || /relational|media|component|dynamic zone/.test(description)) continue;
    const nullable = required.has(prop) ? "" : " | null";
    if (uid === "plugin::upload.file" && prop === "formats") {
      fields.push({ name: prop, ts: "Record<string, StrapiMediaFormat> | null" });
    } else if (/JSON/.test(description)) {
      fields.push({ name: prop, ts: "unknown" });
    } else if (/datetime|date|time/.test(description)) {
      fields.push({ name: prop, ts: `string${nullable}`, filter: "date" });
    } else if (s.type === "integer" || s.type === "number") {
      fields.push({ name: prop, ts: `number${nullable}`, filter: "number" });
    } else if (s.type === "boolean") {
      fields.push({ name: prop, ts: `boolean${nullable}`, filter: "boolean" });
    } else if (Array.isArray(s.enum)) {
      fields.push({ name: prop, ts: `${s.enum.map(lit).join(" | ")}${nullable}`, filter: "enum" });
    } else {
      fields.push({ name: prop, ts: `string${nullable}`, filter: "string" });
    }
  }
  return { uid, kind: "collectionType", fields, relations: [] };
}

export function generateContentTypes(models: Model[], spec: Json, paths: ContentPath[]): string {
  const entries = models.map(fromModel);
  const known = new Set(entries.map((e) => e.uid));
  const external = new Set<string>();
  for (const e of entries) for (const r of e.relations) if (r.type !== "dynamiczone" && !known.has(r.target)) external.add(r.target);
  for (const uid of [...external].sort()) entries.push(fromOpenApi(uid, spec));

  const used = ["BlocksContent", "StrapiMediaFormat"].filter((name) =>
    entries.some((e) => e.fields.some((f) => f.ts.includes(name))),
  );
  const out: string[] = [HEADER];
  if (used.length) out.push(`import type { ${used.join(", ")} } from "../populate/scalars";`);
  out.push("");
  out.push("export interface ContentTypes {");
  for (const e of entries) {
    out.push(`  ${lit(e.uid)}: {`);
    out.push(`    kind: ${lit(e.kind)};`);
    out.push("    fields: {");
    for (const f of e.fields) out.push(`      ${key(f.name)}: ${f.ts};`);
    out.push("    };");
    out.push("    filters: {");
    for (const f of e.fields) if (f.filter) out.push(`      ${key(f.name)}: ${lit(f.filter)};`);
    out.push("    };");
    out.push(e.relations.length ? "    relations: {" : "    relations: {};");
    for (const r of e.relations) {
      const target = r.type === "dynamiczone" ? r.target : lit(r.target);
      out.push(`      ${key(r.name)}: { type: ${lit(r.type)}; target: ${target}; many: ${r.many}; required: ${r.required} };`);
    }
    if (e.relations.length) out.push("    };");
    out.push("  };");
  }
  out.push("}", "");

  const specPaths = spec.paths ?? {};
  const uidByPath = new Map<string, string>();
  for (const m of models) {
    if (m.kind === "collectionType") {
      uidByPath.set(`/${m.pluralName}`, m.uid);
      uidByPath.set(`/${m.pluralName}/{id}`, m.uid);
    } else if (m.kind === "singleType") uidByPath.set(`/${m.singularName}`, m.uid);
  }
  out.push("/** Content API GET routes and the content type each returns. */");
  out.push("export interface ContentTypePaths {");
  for (const p of paths) {
    if (!specPaths[p.path]?.get) continue;
    out.push(`  ${lit(p.path)}: { uid: ${lit(uidByPath.get(p.path)!)}; kind: ${lit(p.kind)} };`);
  }
  out.push("}", "");

  const cts = models.filter((m) => m.kind !== "component").map((m) => lit(m.uid));
  const comps = models.filter((m) => m.kind === "component").map((m) => lit(m.uid));
  out.push(`export type ContentTypeUID = ${cts.join(" | ") || "never"};`);
  out.push(`export type ComponentUID = ${comps.join(" | ") || "never"};`);
  out.push("");
  return out.join("\n");
}
