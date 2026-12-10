#!/usr/bin/env bash
# Removes the example request approval workflow (README, "Example workflow"):
# its folders, its registrations and its switch, then regenerates the types.
# Run it on a clean tree (`pnpm workflow-example:remove`), review `git status`,
# run the tests, commit.
#
# Registrations are marked in the code, so this script finds them:
#   // workflow-example:begin ... // workflow-example:end   a block (also <!-- --> and #), with the blank line before it
#   ... // workflow-example                                  a line
#   ... // workflow-example: drop NAME                       a line keeping everything but `, NAME`
#   CMS_FEATURES_WORKFLOW_EXAMPLE                            a line (Dockerfiles, compose, .env examples)
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ] && [ "${FORCE:-}" != 1 ]; then
  echo "The working tree has changes: commit or stash them first (or FORCE=1)." >&2
  exit 1
fi

echo "Removing the example workflow"

# ─── Folders and files ────────────────────────────────────────────────────────
rm -rf \
  apps/strapi/src/plugins/workflow-example \
  apps/strapi/tests/workflow-example.test.ts \
  packages/strapi-schemas/src/workflow-example
# Client (apps/client): the feature folder and its routes.
rm -rf \
  apps/client/src/features/workflow-example \
  apps/client/src/routes/_protected/requests
rm -f apps/e2e/tests/workflow-example.spec.ts
rmdir apps/client/src/features 2>/dev/null || true
# Client: the header link and the account page card (JSX, so not marked; their imports are).
perl -0pi -e 's/\n *<RequestsLink \/>//; s/\n *<div onClick=\{close\}>\n *<RequestsLink\n.*?\/>\n *<\/div>//s' \
  apps/client/src/components/layout/navbar.tsx
perl -0pi -e 's/\n *<RequestsAccountCard \/>\n//' apps/client/src/routes/_protected/account.tsx

# ─── Marked registrations ─────────────────────────────────────────────────────
files=$(git grep -l -E 'workflow-example(:begin| *$|: drop )|CMS_FEATURES_WORKFLOW_EXAMPLE|example request approval workflow' -- \
  ':!scripts/remove-workflow-example.sh' || true)
for file in $files; do
  [ -f "$file" ] || continue
  case "$file" in *.json) continue ;; esac # edited below
  perl -0pi -e '
    s{(?:^[ \t]*\n)?^[ \t]*(?://|<!--|\#) workflow-example:begin.*?(?://|<!--|\#) workflow-example:end[^\n]*\n}{}gms;
    s{^[ \t]*CMS_FEATURES_AUTH="\$CMS_FEATURES_AUTH" \\\n}{}gm if $ARGV =~ m{^apps/strapi/Dockerfile};
    s{^([^\n]*?), (\w+)([^\n]*?) // workflow-example: drop \2[ \t]*$}{$1$3}gm;
    s{^[^\n]*// workflow-example[ \t]*\n}{}gm;
    s{^[^\n]*(CMS_FEATURES_WORKFLOW_EXAMPLE|example request approval workflow)[^\n]*\n}{}gm;
  ' "$file"
done

# ─── JSON registrations ───────────────────────────────────────────────────────
node -e '
  const fs = require("fs");
  const edit = (file, fn) => {
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    fn(json);
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  };
  edit("packages/strapi-schemas/package.json", (p) => {
    delete p.exports["./workflow-example"];
    delete p.typesVersions["*"]["workflow-example"];
    p.description = p.description.replace(", contact and workflow-example routes", " and contact routes");
  });
  edit("package.json", (p) => delete p.scripts["workflow-example:remove"]);
'
perl -pi -e 's/, "CMS_FEATURES_WORKFLOW_EXAMPLE"//' turbo.json
sed -i.bak '/src\/workflow-example/d' packages/strapi-schemas/src/index.ts && rm packages/strapi-schemas/src/index.ts.bak

# The admin UI's dependencies (no other admin code uses them).
pnpm --filter strapi remove @strapi/design-system @strapi/icons

# ─── Regenerate ───────────────────────────────────────────────────────────────
pnpm install
pnpm cms-types
# The client's route tree without the example's routes (what its router plugin does on dev
# and build), keeping the footer TanStack Start appends.
(
  cd apps/client
  node --input-type=module -e "
    import { readFileSync } from 'node:fs'
    import { createRequire } from 'node:module'
    const plugin = createRequire(process.cwd() + '/package.json').resolve('@tanstack/router-plugin/package.json')
    const { Generator, getConfig } = await import(createRequire(plugin).resolve('@tanstack/router-generator'))
    const marker = '._addFileTypes<FileRouteTypes>()'
    const current = readFileSync('src/routeTree.gen.ts', 'utf8')
    const footer = [current.slice(current.indexOf(marker) + marker.length).trim()]
    const config = getConfig({ target: 'react', autoCodeSplitting: true, routeTreeFileFooter: footer }, process.cwd())
    await new Generator({ config, root: process.cwd() }).run()
  "
)

rm -- "$0"
echo
echo "Done. Review \`git status\`, run the tests (README, \"Example workflow\"), commit."
echo "Tables workflow_example_* stay in existing databases: drop them when you no longer need the data."
