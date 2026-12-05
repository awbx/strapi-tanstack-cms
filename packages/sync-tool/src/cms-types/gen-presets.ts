/**
 * Populate presets: one deep `populate` per content type, `as const` so the
 * literal flows through the populate-aware type layer
 * (`$api.queryOptions("get", "/pages", { params: { query: { populate: pagePopulate } } })`).
 *
 * Components and dynamic zones are populated to the bottom (capped at the type
 * layer's 5 levels), media fully, relations one level (`true`), localizations not.
 */
import { HEADER } from "./header.js";
import { type Model, camel, isMorph } from "./model.js";

type Populate = Record<string, unknown>;
const STAR = { populate: "*" } as const;
const MAX_DEPTH = 5;

export function populateOf(model: Model, byUid: Map<string, Model>, depth: number): Populate {
  const out: Populate = {};
  for (const [name, attr] of Object.entries(model.attributes)) {
    if (attr.type === "media") out[name] = STAR;
    else if (attr.type === "relation" && !isMorph(attr) && !attr.private) out[name] = true;
    else if (attr.type === "component") out[name] = componentEntry(attr.component!, byUid, depth + 1);
    else if (attr.type === "dynamiczone") {
      const on: Populate = {};
      for (const uid of [...(attr.components ?? [])].sort()) on[uid] = componentEntry(uid, byUid, depth + 2);
      out[name] = { on };
    }
  }
  return out;
}

function componentEntry(uid: string, byUid: Map<string, Model>, depth: number): unknown {
  const model = byUid.get(uid);
  if (!model || depth >= MAX_DEPTH) return STAR;
  const nested = populateOf(model, byUid, depth);
  return Object.keys(nested).length ? { populate: nested } : STAR;
}

function render(value: unknown, indent: string): string {
  if (value === true) return "true";
  if (typeof value === "string") return `'${value}'`;
  const entries = Object.entries(value as Populate);
  if (!entries.length) return "{}";
  const inner = indent + "  ";
  const lines = entries.map(([k, v]) => {
    const prop = /^[A-Za-z_$][\w$]*$/.test(k) ? k : `'${k}'`;
    return `${inner}${prop}: ${render(v, inner)},`;
  });
  return `{\n${lines.join("\n")}\n${indent}}`;
}

export function generatePresets(models: Model[]): string {
  const byUid = new Map(models.map((m) => [m.uid, m]));
  const out = [HEADER, `import type { Populate } from "../types";`, ""];
  for (const m of models) {
    if (m.kind === "component") continue;
    const populate = populateOf(m, byUid, 0);
    if (!Object.keys(populate).length) continue;
    out.push(`/** Deep populate for \`${m.uid}\`. */`);
    out.push(`export const ${camel(m.name)}Populate = ${render(populate, "")} as const satisfies Populate<'${m.uid}'>;`);
    out.push("");
  }
  return out.join("\n");
}
