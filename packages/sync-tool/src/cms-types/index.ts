#!/usr/bin/env node
/**
 * `pnpm cms-types`:
 *   1. `strapi openapi generate` on a throwaway SQLite DB, SKIP_SEED=1
 *   2. post-process the spec, `openapi-typescript` -> `paths`
 *   3. ContentTypes map, `as const` populate presets, zod schemas + OpenAPI check
 *
 * `--spec <file>` skips booting Strapi and uses a raw spec from a previous run.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import openapiTS, { astToString } from "openapi-typescript";
import { generateContentTypes } from "./gen-content-types.js";
import { generatePresets } from "./gen-presets.js";
import { generateOpenApiCheck, generateZodSchemas } from "./gen-zod.js";
import { HEADER } from "./header.js";
import { contentPaths, readModels } from "./model.js";
import { CLIENT_GENERATED, OPENAPI_JSON, ROOT, SCHEMAS_GENERATED } from "./paths.js";
import { postprocessOpenApi } from "./postprocess-openapi.js";
import { generateStrapiOpenApi } from "./strapi-openapi.js";

async function write(file: string, content: string) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, "utf-8");
  console.log(`  wrote ${path.relative(ROOT, file)}`);
}

async function main() {
  const specArg = process.argv.indexOf("--spec");
  const models = await readModels();

  console.log(specArg > -1 ? "Reading OpenAPI spec" : "Generating the OpenAPI spec (Strapi on a throwaway SQLite DB, SKIP_SEED=1)");
  const raw = specArg > -1
    ? JSON.parse(await fs.readFile(process.argv[specArg + 1], "utf-8"))
    : await generateStrapiOpenApi();

  const spec = postprocessOpenApi(raw, contentPaths(models));
  await write(OPENAPI_JSON, JSON.stringify(spec, null, 2) + "\n");

  const ast = await openapiTS(spec, { alphabetize: false });
  await write(path.join(CLIENT_GENERATED, "openapi.d.ts"), `${HEADER}\n\n${astToString(ast)}`);
  await write(path.join(CLIENT_GENERATED, "content-types.ts"), generateContentTypes(models, spec, contentPaths(models)));
  await write(path.join(CLIENT_GENERATED, "presets.ts"), generatePresets(models));

  await write(path.join(SCHEMAS_GENERATED, "content-types.ts"), generateZodSchemas(models));
  await write(path.join(SCHEMAS_GENERATED, "openapi-check.ts"), generateOpenApiCheck(models, spec.paths ?? {}));
  await write(path.join(SCHEMAS_GENERATED, "index.ts"), `${HEADER}\nexport * from "./content-types.js";\n`);
  console.log("cms-types: done");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
