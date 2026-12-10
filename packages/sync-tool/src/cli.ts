#!/usr/bin/env node

/**
 * `cms-sync`: client code from the Strapi schema (the schema.json files, the
 * same model `pnpm cms-types` reads).
 *
 * - `sync` (default): component stubs and the BlockManager.
 * - `scaffold <content-type>`: routes (and `--form`) for one content type.
 *
 * Types and populate presets come from `pnpm cms-types` (@cms/strapi-client).
 */

import { Command } from 'commander'
import chalk from 'chalk'
import * as path from 'path'
import { readModels } from './cms-types/model.js'
import { ROOT } from './cms-types/paths.js'
import { generateComponents } from './generators/component-generator.js'
import { generateBlockManager } from './generators/registry-generator.js'
import { planFor, readPreviewKinds, scaffoldFiles, writeScaffold } from './scaffold/index.js'
import { componentSchemas } from './types.js'

const CLIENT_DIR = path.join(ROOT, 'apps/client/src')

const program = new Command()

program
  .name('cms-sync')
  .description('Client code from the Strapi schema: component stubs, BlockManager, route scaffolds')
  .version('1.0.0')

program
  .command('sync', { isDefault: true })
  .description('Component stubs + BlockManager (types: pnpm cms-types)')
  .option('--dry-run', 'Show what would be generated without writing')
  .action(async (options: { dryRun?: boolean }) => {
    try {
      await runSync(Boolean(options.dryRun))
    } catch (error) {
      console.error(chalk.red('❌ Sync failed:'), error)
      process.exit(1)
    }
  })

program
  .command('scaffold')
  .description('Routes for a content type (list + detail, or the single type), and with --form a create form. New files only.')
  .argument('<content-type>', 'singular name, plural name or uid: article, articles, api::article.article')
  .option('--form', 'Also generate src/components/forms/<name>-form.tsx')
  .option('--dry-run', 'Print the files instead of writing them')
  .option('--out <dir>', "Client src directory to write into (default: apps/client/src)")
  .action(async (ref: string, options: { form?: boolean; dryRun?: boolean; out?: string }) => {
    try {
      await runScaffold(ref, options)
    } catch (error) {
      console.error(chalk.red('❌ Scaffold failed:'), error instanceof Error ? error.message : error)
      process.exit(1)
    }
  })

async function runSync(dryRun: boolean) {
  console.log(chalk.blue.bold('\n🔄 Starting CMS Sync...\n'))

  console.log(chalk.blue('📖 Step 1: Reading the Strapi schema (schema.json)'))
  const schemas = componentSchemas(await readModels())
  console.log(chalk.green(`   ✓ Read ${schemas.length} components:`))

  const categories = new Map<string, number>()
  for (const schema of schemas) {
    categories.set(schema.category, (categories.get(schema.category) || 0) + 1)
  }
  for (const [category, count] of categories.entries()) {
    console.log(chalk.gray(`      - ${category}: ${count}`))
  }

  const sectionCount = schemas.filter((s) => s.isSection).length
  console.log(chalk.gray(`      - sections (the page's dynamic zone, for BlockManager): ${sectionCount}`))

  if (dryRun) {
    console.log(chalk.yellow('\n🏃 Dry run mode - no files will be written'))
    return
  }

  console.log(chalk.blue('\n⚛️  Step 2: Generating React component stubs'))
  const componentsDir = path.join(CLIENT_DIR, 'components')
  const result = await generateComponents(schemas, componentsDir)
  console.log(chalk.green(`   ✓ Created ${result.created} new components`))
  if (result.skipped > 0) {
    console.log(chalk.gray(`   ⏭️  Skipped ${result.skipped} existing components`))
  }

  console.log(chalk.blue('\n🎯 Step 3: Generating BlockManager'))
  const blockManagerPath = path.join(componentsDir, 'block-manager.tsx')
  await generateBlockManager(schemas, blockManagerPath)
  console.log(chalk.green(`   ✓ Generated: ${path.relative(ROOT, blockManagerPath)}`))

  console.log(chalk.bold.green('\n✨ Sync complete!\n'))
  console.log(chalk.gray('Summary:'))
  console.log(chalk.gray(`  - ${schemas.length} component schemas read`))
  console.log(chalk.gray(`  - ${result.created} new component stubs created`))
  console.log(chalk.gray(`  - ${sectionCount} sections mapped in BlockManager\n`))

  console.log(chalk.blue('Next steps:'))
  console.log(chalk.gray('  1. pnpm cms-types (types and pagePopulate for new sections)'))
  console.log(chalk.gray('  2. Implement component UI in the generated stubs'))
  console.log(chalk.gray('  3. Run the client: pnpm --filter client dev\n'))
}

async function runScaffold(ref: string, options: { form?: boolean; dryRun?: boolean; out?: string }) {
  // Relative to where pnpm was run (INIT_CWD), not to this package.
  const clientDir = options.out ? path.resolve(process.env.INIT_CWD ?? process.cwd(), options.out) : CLIENT_DIR
  const plan = planFor(await readModels(), ref, { previewKinds: await readPreviewKinds(clientDir) })
  const files = scaffoldFiles(plan, { form: options.form })
  console.log(chalk.blue.bold(`\n🏗️  Scaffolding ${plan.model.uid} (${plan.kind} type) into ${path.relative(ROOT, clientDir) || clientDir}\n`))

  const results = await writeScaffold(files, clientDir, { dryRun: options.dryRun })
  for (const { path: file, status } of results) {
    if (status === 'skipped') console.log(chalk.gray(`  ⏭️  Skipped (exists): ${file}`))
    else if (status === 'created') console.log(chalk.green(`  ✅ Created: ${file}`))
    else console.log(chalk.yellow(`  📝 Would create: ${file}`))
  }
  if (options.dryRun) {
    for (const file of files) {
      if (results.find((r) => r.path === file.path)?.status !== 'would-create') continue
      console.log(chalk.gray(`\n─── ${file.path} ───`))
      console.log(file.content)
    }
    return
  }
  if (results.some((r) => r.status === 'created')) {
    console.log(chalk.blue('\nNext steps:'))
    console.log(chalk.gray('  1. pnpm --filter client dev (or build): regenerates src/routeTree.gen.ts with the new routes'))
    console.log(chalk.gray('  2. Adjust the cards, the detail page and the list fields; link the routes from the navigation\n'))
  }
}

program.parseAsync().catch((error) => {
  console.error(error)
  process.exit(1)
})
