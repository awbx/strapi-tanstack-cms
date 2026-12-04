#!/usr/bin/env node
// Records the `tsc --extendedDiagnostics` instantiation count of this package
// (type layer + type tests) and fails when it grows past the committed budget
// (type-bench.json: baseline + 25%), to catch slow types early.
//
//   node scripts/instantiations.mjs           check against the budget
//   node scripts/instantiations.mjs --update  write the current count as baseline
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tsc = join(dirname(createRequire(import.meta.url).resolve("typescript/package.json")), "bin/tsc");
const benchFile = join(root, "type-bench.json");

let output;
try {
  output = execFileSync(process.execPath, [tsc, "--noEmit", "--extendedDiagnostics", "-p", "tsconfig.json"], {
    cwd: root,
    encoding: "utf-8",
  });
} catch (error) {
  console.error(error.stdout ?? error);
  process.exit(1);
}

const read = (label) => Number(output.match(new RegExp(`^${label}:\\s+([\\d,]+)`, "m"))?.[1].replace(/,/g, ""));
const result = {
  instantiations: read("Instantiations"),
  types: read("Types"),
  checkTimeSeconds: Number(output.match(/^Check time:\s+([\d.]+)s/m)?.[1]),
};

const line = `strapi-client tsc: ${result.instantiations.toLocaleString("en")} instantiations, ${result.types.toLocaleString("en")} types, check ${result.checkTimeSeconds}s`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);

if (process.argv.includes("--update")) {
  writeFileSync(benchFile, JSON.stringify({ instantiations: result.instantiations, types: result.types }, null, 2) + "\n");
  console.log(`baseline written to ${benchFile}`);
} else {
  const { instantiations: baseline } = JSON.parse(readFileSync(benchFile, "utf-8"));
  const budget = Math.round(baseline * 1.25);
  if (result.instantiations > budget) {
    console.error(`over budget: ${result.instantiations} > ${budget} (baseline ${baseline} + 25%). Fix the types or run with --update.`);
    process.exit(1);
  }
}
