/**
 * zod schemas for content types and components (the request `data` shape),
 * from schema.json validations: required, minLength/maxLength, min/max,
 * enumeration, email, regex. `unique` is noted, the server checks it.
 *
 * Also generates a compile-time check that each content type schema matches
 * the OpenAPI requestBody `data` (same keys, same required keys, and a parsed
 * value is assignable to the body).
 */
import { HEADER } from "./header.js";
import { type Attribute, type Model, camel, isManyRelation, isMorph } from "./model.js";

/** Strapi's default UID format (`@strapi/utils` UID_REGEX). */
const UID_REGEX = "^[A-Za-z0-9-_.~]*$";

export const schemaName = (m: Model) => `${camel(m.kind === "component" ? m.uid : m.name)}Schema`;

function zodFor(attr: Attribute, byUid: Map<string, Model>): string | undefined {
  const len = (base: string, required: boolean) => {
    let out = base;
    if (attr.minLength !== undefined) out += `.min(${attr.minLength})`;
    else if (required) out += ".min(1)";
    if (attr.maxLength !== undefined) out += `.max(${attr.maxLength})`;
    if (attr.regex) out += `.regex(new RegExp(${JSON.stringify(attr.regex)}))`;
    return out;
  };
  const range = (base: string) => {
    let out = base;
    if (attr.min !== undefined) out += `.min(${Number(attr.min)})`;
    if (attr.max !== undefined) out += `.max(${Number(attr.max)})`;
    return out;
  };
  const required = Boolean(attr.required);

  switch (attr.type) {
    case "string":
    case "text":
    case "richtext":
    case "password":
      return len("z.string()", required);
    case "uid":
      return len(`z.string()${attr.regex ? "" : `.regex(new RegExp(${JSON.stringify(UID_REGEX)}))`}`, required);
    case "email":
      return len("z.email()", false);
    case "enumeration":
      return `z.enum([${(attr.enum ?? []).map((v) => JSON.stringify(v)).join(", ")}])`;
    case "integer":
      return range("z.number().int()");
    case "float":
    case "decimal":
      return range("z.number()");
    case "biginteger":
      return 'z.string().regex(/^-?\\d+$/)';
    case "boolean":
      return "z.boolean()";
    case "date":
      return "z.iso.date()";
    case "datetime":
    case "timestamp":
      return "z.iso.datetime({ offset: true, local: true })";
    case "time":
      return "z.iso.time()";
    case "json":
      return "z.json()";
    case "blocks":
      return "z.array(z.record(z.string(), z.unknown()))";
    case "media":
      return attr.multiple ? "z.array(z.number().int())" : "z.number().int()";
    case "relation":
      if (isMorph(attr)) return undefined;
      // documentId(s); Strapi also accepts { connect, disconnect, set }.
      return isManyRelation(attr) ? "z.array(z.string())" : "z.string()";
    case "component": {
      const target = byUid.get(attr.component!);
      if (!target) return "z.unknown()";
      const ref = schemaName(target);
      return attr.repeatable ? `z.array(${ref})` : ref;
    }
    case "dynamiczone": {
      const members = (attr.components ?? [])
        .map((uid) => byUid.get(uid))
        .filter((m): m is Model => Boolean(m))
        .map((m) => `${schemaName(m)}.extend({ __component: z.literal(${JSON.stringify(m.uid)}) })`);
      return `z.array(z.discriminatedUnion("__component", [\n      ${members.join(",\n      ")},\n    ]))`;
    }
    default:
      return "z.unknown()";
  }
}

function objectSchema(m: Model, byUid: Map<string, Model>): string {
  const lines: string[] = [];
  for (const [name, attr] of Object.entries(m.attributes)) {
    // Private attributes are not part of the API's input or output (Strapi strips them).
    if (attr.private) continue;
    let expr = zodFor(attr, byUid);
    if (!expr) continue;
    if (attr.default !== undefined) expr += `.default(${JSON.stringify(attr.default)})`;
    else if (!attr.required) expr += ".optional()";
    const comment = attr.unique ? " // unique: checked by the server" : "";
    const prop = /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
    lines.push(`  ${prop}: ${expr},${comment}`);
  }
  return `z.object({\n${lines.join("\n")}\n})`;
}

/** Components first, each after the components it uses. */
function ordered(models: Model[], byUid: Map<string, Model>): Model[] {
  const out: Model[] = [];
  const seen = new Set<string>();
  const visit = (m: Model) => {
    if (seen.has(m.uid)) return;
    seen.add(m.uid);
    for (const attr of Object.values(m.attributes)) {
      for (const uid of [attr.component, ...(attr.components ?? [])]) {
        const dep = uid ? byUid.get(uid) : undefined;
        if (dep) visit(dep);
      }
    }
    out.push(m);
  };
  for (const m of models.filter((m) => m.kind === "component")) visit(m);
  for (const m of models.filter((m) => m.kind !== "component")) visit(m);
  return out;
}

export function generateZodSchemas(models: Model[]): string {
  const byUid = new Map(models.map((m) => [m.uid, m]));
  const out = [HEADER, `import { z } from "zod";`, ""];
  for (const m of ordered(models, byUid)) {
    out.push(`/** \`${m.uid}\` */`);
    out.push(`export const ${schemaName(m)} = ${objectSchema(m, byUid)};`);
    out.push(`export type ${schemaName(m).replace(/^./, (c) => c.toUpperCase()).replace(/Schema$/, "Input")} = z.input<typeof ${schemaName(m)}>;`);
    out.push("");
  }
  return out.join("\n");
}

export function generateOpenApiCheck(models: Model[], specPaths: Record<string, any>): string {
  const out = [
    HEADER,
    `import type { paths } from "@cms/strapi-client/openapi";`,
    `import type { z } from "zod";`,
    `import type * as s from "./content-types.js";`,
    "",
    "// Compile-time only: each content type schema matches the OpenAPI requestBody `data`.",
    "",
    "type Expect<T extends true> = T;",
    "type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;",
    "type RequiredKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T];",
    "/** Set by Strapi, not part of a content type's attributes. */",
    'type System = "locale" | "publishedAt";',
    "type Body<Op> = NonNullable<Op> extends { requestBody?: { content: { \"application/json\": { data: infer D } } } } ? D : never;",
    "type SameKeys<S extends z.ZodType, B> = Same<keyof z.input<S>, Exclude<keyof B, System>>;",
    "type SameRequired<S extends z.ZodType, B> = Same<RequiredKeys<z.input<S>>, Exclude<RequiredKeys<B>, System>>;",
    "type Assignable<S extends z.ZodType, B> = z.output<S> extends Omit<B, System> ? true : false;",
    "",
  ];
  for (const m of models) {
    if (m.kind === "component") continue;
    const [route, method] = m.kind === "collectionType" ? [`/${m.pluralName}`, "post"] : [`/${m.singularName}`, "put"];
    const requestBody = specPaths[route]?.[method]?.requestBody;
    if (!requestBody) continue;
    // A custom route on the core path (POST /lead-form-submissions takes its own body, no `data`).
    const bodySchema = requestBody.content?.["application/json"]?.schema;
    if (bodySchema?.properties && !("data" in bodySchema.properties)) continue;
    const S = `typeof s.${schemaName(m)}`;
    const B = `Body<paths[${JSON.stringify(route)}][${JSON.stringify(method)}]>`;
    const n = camel(m.name);
    out.push(`export type ${n}Keys = Expect<SameKeys<${S}, ${B}>>;`);
    // A single type is written with PUT, where Strapi makes every field optional.
    if (method === "post") out.push(`export type ${n}Required = Expect<SameRequired<${S}, ${B}>>;`);
    out.push(`export type ${n}Assignable = Expect<Assignable<${S}, ${B}>>;`);
  }
  out.push("");
  return out.join("\n");
}
