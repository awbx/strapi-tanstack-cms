/**
 * Runs `strapi openapi generate` against a throwaway SQLite database.
 *
 * The command boots Strapi (register + bootstrap), so it must never reach a
 * real database and must not seed: every DATABASE_* variable is dropped and
 * replaced with a per-run SQLite file under apps/strapi/.tmp, which is deleted
 * afterwards. Process env wins over apps/strapi/.env (dotenv does not
 * override), so a developer's .env pointing at Postgres is ignored.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { STRAPI_DIR, SYNC_TOOL_DIR } from "./paths.js";

export async function generateStrapiOpenApi(): Promise<unknown> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cms-types-"));
  const outFile = path.join(tmpDir, "openapi.json");
  // Relative: config/database.ts joins DATABASE_FILENAME onto apps/strapi.
  const dbRelative = path.join(".tmp", `cms-types-${process.pid}.db`);
  const dbAbsolute = path.join(STRAPI_DIR, dbRelative);

  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("DATABASE_")) env[key] = value;
  }
  Object.assign(env, {
    SKIP_SEED: "1",
    // config/env/test turns auth-extras on with every method, so the spec (and
    // the client types) are complete whatever FEATURES enables (spec: client
    // types are always complete, servers and UI gate features).
    NODE_ENV: "test",
    DATABASE_CLIENT: "sqlite",
    DATABASE_FILENAME: dbRelative,
    // Keep the spec independent of a developer's .env (plugins that call out
    // at boot, or that would change the output).
    OIDC_ENABLED: "false",
    SENTRY_DSN: "",
    S3_BUCKET_UPLOADS: "",
    // Throwaway values: config loading requires them, nothing is signed.
    APP_KEYS: env.APP_KEYS || "cms-types-1,cms-types-2",
    API_TOKEN_SALT: env.API_TOKEN_SALT || "cms-types",
    ADMIN_JWT_SECRET: env.ADMIN_JWT_SECRET || "cms-types",
    TRANSFER_TOKEN_SALT: env.TRANSFER_TOKEN_SALT || "cms-types",
    JWT_SECRET: env.JWT_SECRET || "cms-types",
    ENCRYPTION_KEY: env.ENCRYPTION_KEY || "cms-types",
    // better-sqlite3 is a sync-tool devDependency, kept out of the Strapi
    // image; knex require()s it, and NODE_PATH makes it resolvable.
    NODE_PATH: [path.join(SYNC_TOOL_DIR, "node_modules"), env.NODE_PATH]
      .filter(Boolean)
      .join(path.delimiter),
  });

  const strapiBin = path.join(STRAPI_DIR, "node_modules/.bin/strapi");
  // Strapi loads the compiled app from dist/, and tsc never deletes output whose
  // source is gone: a removed content type would stay in the spec. Start clean.
  await fs.rm(path.join(STRAPI_DIR, "dist"), { recursive: true, force: true });
  try {
    await run(strapiBin, ["openapi", "generate", "-o", outFile], STRAPI_DIR, env);
    return JSON.parse(await fs.readFile(outFile, "utf-8"));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      await fs.rm(dbAbsolute + suffix, { force: true });
    }
  }
}

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`strapi openapi generate exited with ${code}:\n${output}`));
    });
  });
}
