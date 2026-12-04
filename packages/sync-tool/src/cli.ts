#!/usr/bin/env node

/**
 * CLI for syncing Strapi components to the TanStack Start client: component
 * stubs and the BlockManager. Types and populate presets come from
 * `pnpm cms-types` (@cms/strapi-client), not from here.
 */

import { Command } from "commander";
import chalk from "chalk";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import { parseComponentsFile } from "./parser/typescript-parser.js";
import { generateComponents } from "./generators/component-generator.js";
import { generateBlockManager } from "./generators/registry-generator.js";

// Get current directory (ES modules)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Paths (relative to project root)
const PROJECT_ROOT = path.resolve(__dirname, "../../..");
const STRAPI_COMPONENTS_FILE = path.join(
  PROJECT_ROOT,
  "apps/strapi/types/generated/components.d.ts"
);
const CLIENT_DIR = path.join(PROJECT_ROOT, "apps/client/src");

const program = new Command();

program
  .name("cms-sync")
  .description("Sync Strapi components to TanStack Start client")
  .version("1.0.0");

/**
 * Main sync command
 */
program
  .command("sync")
  .description("Component stubs + BlockManager (types: pnpm cms-types)")
  .option("-w, --watch", "Watch for changes")
  .option("--dry-run", "Show what would be generated without writing")
  .action(async (options) => {
    try {
      if (options.watch) {
        console.log(chalk.yellow("👀 Watch mode not implemented yet"));
        console.log(
          chalk.yellow("   Run sync manually for now: npm run cms-sync")
        );
        return;
      }

      await runSync(options.dryRun);
    } catch (error) {
      console.error(chalk.red("❌ Sync failed:"), error);
      process.exit(1);
    }
  });

/**
 * Run the full sync workflow
 */
async function runSync(dryRun: boolean = false) {
  console.log(chalk.blue.bold("\n🔄 Starting CMS Sync...\n"));

  // Step 1: Check if Strapi components file exists
  console.log(chalk.blue("📋 Step 1: Checking Strapi components file"));
  try {
    await fs.access(STRAPI_COMPONENTS_FILE);
    console.log(chalk.gray(`   Found: ${STRAPI_COMPONENTS_FILE}`));
  } catch {
    throw new Error(
      `Strapi components file not found: ${STRAPI_COMPONENTS_FILE}\n` +
        "Make sure Strapi has generated types."
    );
  }

  // Step 2: Parse components
  console.log(chalk.blue("\n📖 Step 2: Parsing component definitions"));
  const schemas = parseComponentsFile(STRAPI_COMPONENTS_FILE);
  console.log(chalk.green(`   ✓ Parsed ${schemas.length} components:`));

  const categories = new Map<string, number>();
  for (const schema of schemas) {
    categories.set(schema.category, (categories.get(schema.category) || 0) + 1);
  }
  for (const [category, count] of categories.entries()) {
    console.log(chalk.gray(`      - ${category}: ${count}`));
  }

  const sectionCount = schemas.filter((s) => s.isSection).length;
  console.log(
    chalk.gray(`      - sections (for BlockManager): ${sectionCount}`)
  );

  if (dryRun) {
    console.log(chalk.yellow("\n🏃 Dry run mode - no files will be written"));
    return;
  }

  // Step 3: Generate component stubs
  console.log(chalk.blue("\n⚛️  Step 3: Generating React component stubs"));
  const componentsDir = path.join(CLIENT_DIR, "components");
  const result = await generateComponents(schemas, componentsDir);
  console.log(chalk.green(`   ✓ Created ${result.created} new components`));
  if (result.skipped > 0) {
    console.log(
      chalk.gray(`   ⏭️  Skipped ${result.skipped} existing components`)
    );
  }

  // Step 4: Generate BlockManager
  console.log(chalk.blue("\n🎯 Step 4: Generating BlockManager"));
  const blockManagerPath = path.join(componentsDir, "block-manager.tsx");
  await generateBlockManager(schemas, blockManagerPath);
  console.log(
    chalk.green(
      `   ✓ Generated: ${path.relative(PROJECT_ROOT, blockManagerPath)}`
    )
  );

  // Success summary
  console.log(chalk.bold.green("\n✨ Sync complete!\n"));
  console.log(chalk.gray("Summary:"));
  console.log(chalk.gray(`  - ${schemas.length} component schemas parsed`));
  console.log(chalk.gray(`  - ${result.created} new component stubs created`));
  console.log(
    chalk.gray(`  - ${sectionCount} sections mapped in BlockManager\n`)
  );

  console.log(chalk.blue("Next steps:"));
  console.log(chalk.gray("  1. pnpm cms-types (types and pagePopulate for new sections)"));
  console.log(chalk.gray("  2. Implement component UI in the generated stubs"));
  console.log(chalk.gray("  3. Run the client: pnpm --filter client dev\n"));
}

program.parse();
