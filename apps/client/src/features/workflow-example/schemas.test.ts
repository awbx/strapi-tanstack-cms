import { requestDraftSchema, type WorkflowRequest } from '@cms/strapi-schemas/workflow-example'
import { describe, expect, it } from 'vitest'

import { initialStep } from './components/request-stepper'
import { contactFormSchema, detailsFormSchema, emptyFormValues, formErrorBody, fromRequest, kindFormSchema, type RequestFormValues, toInput } from './schemas'

const NEXT_YEAR = `${new Date().getFullYear() + 1}-03-14`
const id = (n: number) => `doc${String(n).padStart(21, '0')}`

const filled: RequestFormValues = {
  ...emptyFormValues,
  kind: 'equipment',
  title: 'Projector for the offsite',
  tags: [id(9)],
  neededOn: NEXT_YEAR,
  items: [{ equipment: id(1), quantity: 2, note: '' }],
  contactName: 'Ada',
  contactEmail: 'ada@example.com',
  watchers: ['grace@example.com'],
}

describe('step schemas', () => {
  it('kind: a kind and a title of 3 characters or more', () => {
    expect(kindFormSchema.safeParse({ kind: '', title: 'ab', description: '', tags: [] }).error?.issues.map((issue) => issue.path[0])).toEqual([
      'kind',
      'title',
    ])
    expect(kindFormSchema.safeParse({ kind: 'room', title: 'Planning', description: '', tags: [] }).success).toBe(true)
  })

  it('details: rooms and events need a site and a location, equipment at least one line', () => {
    const base = { neededOn: NEXT_YEAR, site: '', location: '', items: [] }
    expect(detailsFormSchema('room').safeParse(base).error?.issues.map((issue) => issue.path[0])).toEqual(['site', 'location'])
    expect(detailsFormSchema('equipment').safeParse(base).error?.issues.map((issue) => issue.message)).toEqual(['Add at least one item'])
    expect(detailsFormSchema('equipment').safeParse({ ...base, items: [{ equipment: id(1), quantity: 51, note: '' }] }).success).toBe(false)
    expect(detailsFormSchema('room').safeParse({ ...base, neededOn: '2000-01-01', site: id(1), location: id(2) }).success).toBe(false)
  })

  it('contact: an email, and a phone in international format or none', () => {
    const contact = { contactName: 'Ada', contactEmail: 'ada@example.com', contactPhone: '', watchers: [] }
    expect(contactFormSchema.safeParse(contact).success).toBe(true)
    expect(contactFormSchema.safeParse({ ...contact, contactPhone: '0600' }).success).toBe(false)
    expect(contactFormSchema.safeParse({ ...contact, watchers: ['not an email'] }).success).toBe(false)
  })
})

describe('toInput', () => {
  it("sends each step's fields as a draft Strapi accepts", () => {
    for (const step of ['kind', 'details', 'contact'] as const) {
      expect(requestDraftSchema.safeParse(toInput(step, filled)).success, step).toBe(true)
    }
    expect(toInput('details', filled)).toEqual({ neededOn: NEXT_YEAR, location: null, items: [{ equipment: id(1), quantity: 2 }] })
    expect(toInput('details', { ...filled, kind: 'room', location: id(3) })).toMatchObject({ location: id(3), items: [] })
  })

  it('round-trips through a saved request', () => {
    const request = {
      kind: 'equipment',
      title: filled.title,
      description: null,
      neededOn: NEXT_YEAR,
      location: null,
      items: [{ equipment: { documentId: id(1), name: 'Projector', sku: 'PRJ-1' }, quantity: 2, note: null }],
      contactName: 'Ada',
      contactEmail: 'ada@example.com',
      contactPhone: null,
      tags: [{ documentId: id(9), name: 'Meetups', slug: 'meetups' }],
      watchers: [{ name: 'grace', email: 'grace@example.com' }],
    } as unknown as WorkflowRequest
    expect(fromRequest(request)).toEqual(filled)
  })
})

describe('initialStep', () => {
  it('opens the asked step only when the steps before it are complete', () => {
    expect(initialStep(emptyFormValues, 'review', 'start')).toBe('kind')
    expect(initialStep({ ...emptyFormValues, kind: 'room', title: 'Planning' }, 'contact', 'start')).toBe('details')
    expect(initialStep(filled, null, 'furthest')).toBe('review')
    expect(initialStep(filled, 'details', 'review')).toBe('details')
  })
})

describe('formErrorBody', () => {
  it('shows an error on a list entry on the list field', () => {
    const body = { data: null, error: { status: 400, details: { errors: [{ path: ['watchers', 1], message: 'Unknown' }, { path: ['items', 0, 'quantity'], message: 'Too many' }] } } }
    expect(formErrorBody(body).error.details.errors.map((entry) => entry.path)).toEqual([['watchers'], ['items', 0, 'quantity']])
  })
})
