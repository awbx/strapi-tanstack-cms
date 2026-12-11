/**
 * Lists UI strings written in JSX instead of `t('…')` (lib/i18n): `pnpm
 * --filter client i18n:check`. The same check runs in the unit tests
 * (hardcoded-strings.test.ts).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { findHardcodedStrings } from '../src/lib/i18n/hardcoded-strings.ts'
import { I18N_SCAN_EXCLUDE } from '../src/lib/i18n/hardcoded-strings.config.ts'

const src = fileURLToPath(new URL('../src', import.meta.url))

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

let count = 0
for (const path of files(src)) {
  const rel = relative(src, path)
  if (!rel.endsWith('.tsx') || /\.test\.tsx$/.test(rel) || I18N_SCAN_EXCLUDE.some((p) => rel.startsWith(p))) continue
  for (const hit of findHardcodedStrings(readFileSync(path, 'utf8'))) {
    count++
    console.log(`src/${rel}:${hit.line}  ${hit.text}`)
  }
}
console.log(count ? `\n${count} hard-coded string(s): use t('…') (src/lib/i18n), or mark the line i18n-ignore.` : 'No hard-coded strings.')
process.exitCode = count ? 1 : 0
