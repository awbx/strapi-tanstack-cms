/**
 * Fixes to Strapi's experimental OpenAPI output before openapi-typescript.
 * Each fix is narrow and documented; the drift check shows when a Strapi
 * upgrade changes the raw output.
 */

type Json = any;

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const BOOLEAN_COERCION = ["0", "1", "t", "true", "f", "false"];

export interface ContentPath {
  path: string;
  /** list: `/articles`; detail: `/articles/{id}`; single: `/global` */
  kind: "list" | "detail" | "single";
}

export function postprocessOpenApi(spec: Json, contentPaths: ContentPath[]): Json {
  walkSchemas(spec, (schema) => {
    stripGenerationTimestamps(schema);
    fixBooleanCoercion(schema);
  });

  for (const pathItem of Object.values<Json>(spec.paths ?? {})) {
    for (const op of Object.values<Json>(pathItem)) {
      if (!op || typeof op !== "object" || !op.responses) continue;
      const body = op.requestBody?.content?.["application/json"]?.schema;
      if (body) walkSchemas(body, optionalWhenDefaulted);
      addErrorResponses(op);
    }
  }

  for (const { path, kind } of contentPaths) {
    const schema = spec.paths?.[path]?.get?.responses?.["200"]?.content?.["application/json"]?.schema;
    if (!schema?.properties) continue;
    schema.properties.meta = kind === "list" ? { $ref: "#/components/schemas/StrapiListMeta" } : { type: "object" };
    schema.required = Array.from(new Set([...(schema.required ?? []), "meta"]));
  }

  spec.components ??= {};
  spec.components.schemas ??= {};
  Object.assign(spec.components.schemas, SHARED_SCHEMAS);
  return spec;
}

/**
 * `publishedAt` gets `default: <the time the spec was generated>`, which makes
 * the output differ on every run and marks the field required. Drop both.
 */
function stripGenerationTimestamps(schema: Json) {
  const props = schema.properties;
  if (!props || typeof props !== "object") return;
  for (const [name, prop] of Object.entries<Json>(props)) {
    if (prop && typeof prop.default === "string" && ISO_TIMESTAMP.test(prop.default)) {
      delete prop.default;
      if (Array.isArray(schema.required)) {
        schema.required = schema.required.filter((r: string) => r !== name);
      }
    }
  }
}

/**
 * Request bodies type booleans as Strapi's coercion input
 * (`"0" | "1" | "t" | "true" | "f" | "false" | null`). JSON clients send booleans.
 */
function fixBooleanCoercion(schema: Json) {
  const props = schema.properties;
  if (!props || typeof props !== "object") return;
  for (const [name, prop] of Object.entries<Json>(props)) {
    const anyOf = prop?.anyOf;
    if (!Array.isArray(anyOf) || anyOf.length !== 2) continue;
    const str = anyOf.find((s: Json) => s?.type === "string");
    const nul = anyOf.find((s: Json) => s?.type === "null");
    if (str && nul && JSON.stringify([...str.enum ?? []].sort()) === JSON.stringify([...BOOLEAN_COERCION].sort())) {
      const { anyOf: _drop, ...rest } = prop;
      props[name] = { ...rest, type: ["boolean", "null"] };
    }
  }
}

/** A field with a default is optional in a request body (Strapi fills it in). */
function optionalWhenDefaulted(schema: Json) {
  if (!Array.isArray(schema.required) || !schema.properties) return;
  schema.required = schema.required.filter((name: string) => schema.properties[name]?.default === undefined);
}

function addErrorResponses(op: Json) {
  for (const [status, response] of Object.entries<Json>(op.responses)) {
    if (Number(status) < 400 || !response || response.$ref) continue;
    response.content ??= {
      "application/json": { schema: { $ref: "#/components/schemas/StrapiError" } },
    };
  }
}

function walkSchemas(node: Json, visit: (schema: Json) => void) {
  if (Array.isArray(node)) {
    for (const item of node) walkSchemas(item, visit);
    return;
  }
  if (!node || typeof node !== "object") return;
  if (node.properties && typeof node.properties === "object") visit(node);
  for (const value of Object.values(node)) walkSchemas(value, visit);
}

/** Matches `StrapiError` in @cms/strapi-client (src/error.ts). */
const SHARED_SCHEMAS: Record<string, Json> = {
  StrapiError: {
    type: "object",
    properties: {
      data: { type: "null" },
      error: {
        type: "object",
        properties: {
          status: { type: "integer" },
          name: { type: "string" },
          message: { type: "string" },
          details: { type: "object", additionalProperties: {} },
        },
        required: ["status", "name", "message", "details"],
      },
    },
    required: ["data", "error"],
  },
  StrapiListMeta: {
    type: "object",
    properties: {
      pagination: {
        type: "object",
        properties: {
          page: { type: "integer" },
          pageSize: { type: "integer" },
          pageCount: { type: "integer" },
          total: { type: "integer" },
          start: { type: "integer" },
          limit: { type: "integer" },
        },
      },
    },
    required: ["pagination"],
  },
};
