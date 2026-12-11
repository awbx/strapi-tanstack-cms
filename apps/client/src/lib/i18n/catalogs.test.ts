/**
 * Every catalog against English: a key English has and a catalog lacks
 * fails here (the partial catalogs too, so a new language's gaps are
 * listed), as do extra keys, placeholders that differ, and plurals without
 * an `other` form.
 */
import { describe, expect, it } from 'vitest'

import { en } from './messages/en'
import { SCHEMA_MESSAGE_IDS } from './messages/schema'
import { CATALOGS, SCHEMA_CATALOGS } from './translate'

type Node = string | { [key: string]: Node }

function leaves(node: Node, prefix = ''): Map<string, Node> {
  const out = new Map<string, Node>()
  if (typeof node === 'string' || 'other' in node) {
    out.set(prefix, node)
    return out
  }
  for (const [key, child] of Object.entries(node)) {
    for (const [path, value] of leaves(child, prefix ? `${prefix}.${key}` : key)) out.set(path, value)
  }
  return out
}

const placeholders = (value: Node) =>
  [...new Set((typeof value === 'string' ? [value] : Object.values(value).map(String)).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))]
    .filter((name) => name !== 'count')
    .sort()

const english = leaves(en as unknown as Node)

describe.each(Object.entries(CATALOGS).filter(([code]) => code !== 'en'))('catalog %s', (code, catalog) => {
  const keys = leaves(catalog as unknown as Node)

  it('has every key English has', () => {
    expect([...english.keys()].filter((key) => !keys.has(key))).toEqual([])
  })

  it('has no key English lacks', () => {
    expect([...keys.keys()].filter((key) => !english.has(key))).toEqual([])
  })

  it('uses the same placeholders', () => {
    const differ = [...keys].filter(([key, value]) => english.has(key) && placeholders(value).join() !== placeholders(english.get(key)!).join())
    expect(differ.map(([key]) => key)).toEqual([])
  })

  it('gives plurals an `other` form and the language’s categories', () => {
    const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories
    for (const [key, value] of keys) {
      if (typeof value === 'string') continue
      expect(value.other, key).toBeTypeOf('string')
      // `one` where the language has it (`many` is for big numbers in French: `other` serves).
      if (categories.includes('one')) expect(value.one, key).toBeTypeOf('string')
    }
  })

  it('translates every schema message', () => {
    const schema = SCHEMA_CATALOGS[code] ?? {}
    expect(SCHEMA_MESSAGE_IDS.filter((id) => !schema[id])).toEqual([])
    for (const id of SCHEMA_MESSAGE_IDS) expect(placeholders(schema[id]!), id).toEqual(placeholders(id))
  })
})

describe('catalog en', () => {
  it('gives every plural an `other` form', () => {
    for (const [key, value] of english) if (typeof value !== 'string') expect(value.other, key).toBeTypeOf('string')
  })
})
