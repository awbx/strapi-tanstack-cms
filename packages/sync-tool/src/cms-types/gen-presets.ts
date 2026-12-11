/**
 * Populate presets: one deep `populate` per content type, `as const` so the
 * literal flows through the populate-aware type layer
 * (`$api.queryOptions("get", "/pages", { params: { query: { populate: pagePopulate } } })`).
 *
 * Components and dynamic zones are populated to the bottom, media fully,
 * relations one level (`true`), localizations not. A relation from a component
 * to a content type (`sections.shared-section` -> `api::shared-section.shared-section`)
 * is embedded content: it is populated with the target's own deep populate.
 * Everything stops at the type layer's 5 levels (`MaxDepth` in
 * strapi-client/src/populate/schema.ts), where only `true` is accepted.
 */
import { HEADER } from "./header.js";
import { type Model, camel, isMorph } from "./model.js";

type Populate = Record<string, unknown>;
const STAR = { populate: "*" } as const;
const MAX_DEPTH = 5;

/** Whether an entry of a populate object `depth` levels down is on the type layer's last level (`IsLast`). */
const isLast = (depth: number) => depth + 1 >= MAX_DEPTH;

/**
 * `model`'s populate object, `depth` levels down. `seen`: the content types
 * embedded on the way down, never embedded again (no cycles).
 */
export function populateOf(model: Model, byUid: Map<string, Model>, depth = 0, seen: ReadonlySet<string> = new Set([model.uid])): Populate {
  const out: Populate = {};
  for (const [name, attr] of Object.entries(model.attributes)) {
    if (attr.type === "media") out[name] = isLast(depth) ? true : STAR;
    else if (attr.type === "relation" && !isMorph(attr) && !attr.private) out[name] = relationEntry(model, attr.target, byUid, depth, seen);
    else if (attr.type === "component") out[name] = isLast(depth) ? true : componentEntry(attr.component!, byUid, depth + 1, seen);
    else if (attr.type === "dynamiczone") {
      if (isLast(depth)) {
        out[name] = true;
        continue;
      }
      const on: Populate = {};
      for (const uid of [...(attr.components ?? [])].sort()) on[uid] = componentEntry(uid, byUid, depth + 1, seen);
      out[name] = { on };
    }
  }
  return out;
}

function componentEntry(uid: string, byUid: Map<string, Model>, depth: number, seen: ReadonlySet<string>): unknown {
  const model = byUid.get(uid);
  if (!model) return STAR;
  const nested = populateOf(model, byUid, depth, seen);
  return Object.keys(nested).length ? { populate: nested } : STAR;
}

/** `true`; for a component's relation to a content type, that type's own populate. */
function relationEntry(source: Model, target: string | undefined, byUid: Map<string, Model>, depth: number, seen: ReadonlySet<string>): unknown {
  const model = target ? byUid.get(target) : undefined;
  if (source.kind !== "component" || !model || model.kind === "component" || seen.has(model.uid) || isLast(depth)) return true;
  const nested = populateOf(model, byUid, depth + 1, new Set([...seen, model.uid]));
  return Object.keys(nested).length ? { populate: nested } : true;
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
    const populate = populateOf(m, byUid);
    if (!Object.keys(populate).length) continue;
    out.push(`/** Deep populate for \`${m.uid}\`. */`);
    out.push(`export const ${camel(m.name)}Populate = ${render(populate, "")} as const satisfies Populate<'${m.uid}'>;`);
    out.push("");
  }
  return out.join("\n");
}
