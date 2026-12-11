import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { findHardcodedStrings } from './hardcoded-strings'
import { I18N_SCAN_EXCLUDE } from './hardcoded-strings.config'

describe('findHardcodedStrings', () => {
  it('finds JSX text and read attributes', () => {
    const source = [
      'export function A({ n }: { n: number }) {',
      '  return (',
      '    <div aria-label="Main navigation" className="flex">',
      '      <p>Hello there</p>',
      '      <TextField label="Email" placeholder={`Page ${n}`} />',
      "      <Button aria-label={t('nav.home')}>{t('nav.home')}</Button>",
      '      <span>{count}</span> · <span>42</span>',
      '    </div>',
      '  )',
      '}',
    ].join('\n')
    expect(findHardcodedStrings(source)).toEqual([
      { line: 4, text: 'Hello there' },
      { line: 3, text: 'aria-label="Main navigation"' },
      { line: 5, text: 'label="Email"' },
      { line: 5, text: 'placeholder="Page ${n}"' },
    ])
  })

  it('skips comments, TypeScript generics and lines marked i18n-ignore', () => {
    const source = [
      'type P = Omit<A, "b"> & BaseFieldProps',
      'interface Q extends Array<string> {}',
      '{/* A comment > with text < */}',
      '// i18n-ignore: the brand',
      '<span>Acme</span>',
      'const x = a > b ? <i>{y}</i> : null',
    ].join('\n')
    expect(findHardcodedStrings(source)).toEqual([])
  })
})

/**
 * The site's components: no UI string written in JSX. Use `t('…')`
 * (lib/i18n/use-t.tsx) with a key in messages/en.ts and fr.ts, or mark a
 * line that must stay (a brand, a code sample) with `i18n-ignore`.
 */
describe('src/', () => {
  const src = fileURLToPath(new URL('../..', import.meta.url))
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? files(path) : [path]
    })

  it('has no hard-coded UI strings in JSX', () => {
    const found = files(src)
      .map((path) => relative(src, path))
      .filter((rel) => rel.endsWith('.tsx') && !rel.endsWith('.test.tsx') && !I18N_SCAN_EXCLUDE.some((p) => rel.startsWith(p)))
      .flatMap((rel) => findHardcodedStrings(readFileSync(join(src, rel), 'utf8')).map((hit) => `src/${rel}:${hit.line}  ${hit.text}`))
    expect(found).toEqual([])
  })
})
