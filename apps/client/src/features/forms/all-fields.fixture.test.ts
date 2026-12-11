import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { DATA_FIELD_TYPES, listFields, STRUCTURE_TYPES, validateDefinition, walkUi } from '@cms/forms'
import { describe, expect, it } from 'vitest'

import { allFieldsDefinition } from './all-fields.fixture'

/** The e2e spec's copy (it has no @cms/forms): UPDATE_FIXTURES=1 rewrites it. */
const E2E_FIXTURE = fileURLToPath(new URL('../../../../e2e/tests/fixtures/all-fields.json', import.meta.url))

describe('the all-fields fixture', () => {
  const definition = allFieldsDefinition()

  it('is a valid definition with every field type and structure element', () => {
    const report = validateDefinition(definition)
    expect(report.errors).toEqual([])
    const types = new Set(listFields(definition).map((field) => field.type))
    expect(DATA_FIELD_TYPES.filter((type) => !types.has(type))).toEqual([])
    const widgets = new Set<string>()
    walkUi(definition.uischema, (element) => {
      if (element.type === 'Group') widgets.add('section')
      if (element.type === 'Category') widgets.add('step')
      const widget = (element as { 'x-cms'?: { widget?: string } })['x-cms']?.widget
      if (element.type === 'Label') widgets.add(widget ?? 'paragraph')
    })
    expect(STRUCTURE_TYPES.filter((type) => !widgets.has(type))).toEqual([])
  })

  it('is what the e2e spec creates', () => {
    const json = `${JSON.stringify(definition, null, 2)}\n`
    if (process.env.UPDATE_FIXTURES === '1' || !existsSync(E2E_FIXTURE)) writeFileSync(E2E_FIXTURE, json)
    expect(readFileSync(E2E_FIXTURE, 'utf8')).toBe(json)
  })
})
