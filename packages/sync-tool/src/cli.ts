#!/usr/bin/env node

/**
 * CLI for syncing Strapi components to TanStack Start client
 */

import { Command } from "commander";
import chalk from "chalk";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";
import { parseComponentsFile } from "./parser/typescript-parser.js";
import { generateClientTypes } from "./generators/type-generator.js";
import { generateComponents } from "./generators/component-generator.js";
import { generateBlockManager } from "./generators/registry-generator.js";
import { generatePopulations } from "./generators/population-generator.js";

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
  .description("Full sync: types + components + registry + populations")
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
 * Types-only command (faster for development)
 */
program
  .command("types-only")
  .description("Generate only TypeScript types (faster for development)")
  .action(async () => {
    try {
      console.log(chalk.blue("🔄 Generating types only..."));

      // Parse components
      console.log(chalk.gray(`📖 Reading: ${STRAPI_COMPONENTS_FILE}`));
      const schemas = parseComponentsFile(STRAPI_COMPONENTS_FILE);
      console.log(chalk.green(`✓ Parsed ${schemas.length} components`));

      // Generate types
      const typesOutputPath = path.join(
        CLIENT_DIR,
        "lib/strapi/generated/types.ts"
      );
      await fs.mkdir(path.dirname(typesOutputPath), { recursive: true });

      const typesContent = generateClientTypes(schemas);
      await fs.writeFile(typesOutputPath, typesContent, "utf-8");
      console.log(chalk.green(`✓ Generated types: ${typesOutputPath}`));

      console.log(chalk.bold.green("\n✨ Types generation complete!"));
    } catch (error) {
      console.error(chalk.red("❌ Types generation failed:"), error);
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

  // Step 3: Generate types
  console.log(chalk.blue("\n📝 Step 3: Generating TypeScript types"));
  const typesOutputPath = path.join(
    CLIENT_DIR,
    "lib/strapi/generated/types.ts"
  );
  await fs.mkdir(path.dirname(typesOutputPath), { recursive: true });

  const typesContent = generateClientTypes(schemas);
  await fs.writeFile(typesOutputPath, typesContent, "utf-8");
  console.log(
    chalk.green(
      `   ✓ Generated: ${path.relative(PROJECT_ROOT, typesOutputPath)}`
    )
  );

  // Step 4: Generate populations
  console.log(chalk.blue("\n🌲 Step 4: Generating population configurations"));
  const populationsOutputPath = path.join(
    CLIENT_DIR,
    "lib/strapi/populations.ts"
  );
  await generatePopulations(schemas, populationsOutputPath);
  console.log(
    chalk.green(
      `   ✓ Generated: ${path.relative(PROJECT_ROOT, populationsOutputPath)}`
    )
  );

  // Step 5: Generate component stubs
  console.log(chalk.blue("\n⚛️  Step 5: Generating React component stubs"));
  const componentsDir = path.join(CLIENT_DIR, "components");
  const result = await generateComponents(schemas, componentsDir);
  console.log(chalk.green(`   ✓ Created ${result.created} new components`));
  if (result.skipped > 0) {
    console.log(
      chalk.gray(`   ⏭️  Skipped ${result.skipped} existing components`)
    );
  }

  // Step 6: Generate BlockManager
  console.log(chalk.blue("\n🎯 Step 6: Generating BlockManager"));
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
    chalk.gray(`  - ${sectionCount} sections mapped in BlockManager`)
  );
  console.log(chalk.gray(`  - Types, populations, and registry generated\n`));

  console.log(chalk.blue("Next steps:"));
  console.log(chalk.gray("  1. Implement component UI in the generated stubs"));
  console.log(chalk.gray("  2. Run the client: npm run dev -w client"));
  console.log(
    chalk.gray("  3. Create pages in Strapi and view them in the client\n")
  );
}

program.parse();
