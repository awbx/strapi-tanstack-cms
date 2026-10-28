// Leaves out the npm "packages" Syft reads from package.json files that are
// not an installed package, which match advisories of unrelated npm packages
// of the same name: the image's own workspace (under /app, outside
// node_modules: apps/strapi/package.json is "strapi") and files inside
// another installed package (resolve/test/.../package.json is
// "monorepo-symlink-test", a name since taken by a malicious package).
// A file inside a package of its own name (mkdirp/dist/cjs/package.json) is
// that package, and kept.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2];
const bom = JSON.parse(readFileSync(file, "utf8"));
const pkgDir = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\/(.+)$/;

const notInstalled = (c) => {
  if (!c.purl?.startsWith("pkg:npm/")) return false;
  const name = c.group ? `${c.group}/${c.name}` : c.name;
  const paths = (c.properties ?? [])
    .filter((p) => /^syft:location:\d+:path$/.test(p.name))
    .map((p) => p.value);
  return (
    paths.length > 0 &&
    paths.every((p) => {
      if (!p.endsWith("/package.json")) return false;
      const m = p.match(pkgDir);
      if (!m) return p.startsWith("/app/");
      return m[2] !== "package.json" && m[1] !== name;
    })
  );
};

const drop = new Set((bom.components ?? []).filter(notInstalled).map((c) => c["bom-ref"]));
bom.components = (bom.components ?? []).filter((c) => !drop.has(c["bom-ref"]));
if (bom.dependencies) {
  bom.dependencies = bom.dependencies
    .filter((d) => !drop.has(d.ref))
    .map((d) => (d.dependsOn ? { ...d, dependsOn: d.dependsOn.filter((r) => !drop.has(r)) } : d));
}
writeFileSync(file, JSON.stringify(bom));
console.info(`${drop.size} package.json files that are not installed npm packages left out`);
