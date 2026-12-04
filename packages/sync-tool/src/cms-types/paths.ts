import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, "../../../..");
export const STRAPI_DIR = path.join(ROOT, "apps/strapi");
export const SYNC_TOOL_DIR = path.join(ROOT, "packages/sync-tool");
export const CLIENT_PKG_DIR = path.join(ROOT, "packages/strapi-client");
export const SCHEMAS_PKG_DIR = path.join(ROOT, "packages/strapi-schemas");

/** Post-processed OpenAPI document (committed: reviewable API diff). */
export const OPENAPI_JSON = path.join(CLIENT_PKG_DIR, "openapi/strapi.json");
export const CLIENT_GENERATED = path.join(CLIENT_PKG_DIR, "src/generated");
export const SCHEMAS_GENERATED = path.join(SCHEMAS_PKG_DIR, "src/generated");
