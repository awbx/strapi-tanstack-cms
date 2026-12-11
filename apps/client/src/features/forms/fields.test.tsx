// @vitest-environment jsdom
/**
 * The field widgets, group by group: what each one shows and the answer it
 * puts in the submission (the shapes of packages/forms/SPEC.md §9).
 */
import { queryOptions } from '@tanstack/react-query'
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { show, small, tr } from './testing'

configure({ asyncUtilTimeout: 3000 })

// cmdk scrolls the active option into view; jsdom has no layout.
Element.prototype.scrollIntoView ??= () => undefined

const submitForm = vi.fn()

vi.mock('./api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>()
  return {
    ...actual,
    submitForm: (...args: unknown[]) => submitForm(...args),
    startForm: () => undefined,
    uploadFormFile: vi.fn(),
    formQueries: {
      ...actual.formQueries,
      options: (slug: string, field: string, locale?: string, q?: string) =>
        queryOptions({
          queryKey: ['forms', 'options', slug, field, locale ?? null, q ?? ''],
          queryFn: async () => [
            { value: 'evt-1', label: 'Open day' },
            { value: 'evt-2', label: 'Workshop' },
          ].filter((option) => !q || option.label.toLowerCase().includes(q.toLowerCase())),
        }),
    },
  }
})

/** Submits and returns the answers sent. */
async function answers() {
  submitForm.mockResolvedValue({ id: 's1', success: { type: 'message', message: 'ok' } })
  fireEvent.click(screen.getByRole('button', { name: /^(Submit|Envoyer)$/ }))
  await waitFor(() => expect(submitForm).toHaveBeenCalled())
  return submitForm.mock.calls[0]![1].answers as Record<string, unknown>
}

/** An option of the open searchable list (not a native select's option). */
const listOption = async (name: string) => {
  let found: HTMLElement | undefined
  await waitFor(() => {
    found = screen.getAllByRole('option', { name, hidden: true }).find((option) => option.hasAttribute('cmdk-item'))
    expect(found).toBeTruthy()
  })
  return found!
}

const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  window.localStorage.clear()
  submitForm.mockReset()
})
afterEach(() => cleanup())

describe('text family', () => {
  it('answers text, email, URL, phone, password, long and rich text, colour', async () => {
    show(
      small([
        ['shortText', 'short'],
        ['email', 'mail'],
        ['url', 'site'],
        ['password', 'code', { pin: true }],
        ['longText', 'long'],
        ['richText', 'rich'],
        ['color', 'colour'],
      ]),
    )
    expect(screen.getByLabelText(/^mail/).getAttribute('type')).toBe('email')
    expect(screen.getByLabelText(/^site/).getAttribute('type')).toBe('url')
    expect(screen.getByLabelText(/^code/).getAttribute('type')).toBe('password')
    type(/^short/, 'Hi')
    type(/^mail/, 'a@b.co')
    type(/^site/, 'https://example.com')
    type(/^code/, '1234')
    type(/^long/, 'Line one\nLine two')
    type(/^rich/, 'First paragraph\n\nSecond')
    type(/^colour/, '#336699')
    const sent = await answers()
    expect(sent).toMatchObject({ short: 'Hi', mail: 'a@b.co', site: 'https://example.com', code: '1234', long: 'Line one\nLine two', colour: '#336699' })
    expect(sent.rich).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First paragraph' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] }] })
  })

  it('answers a phone number in international format, from its default country', async () => {
    const { container } = show(small([['phone', 'tel', { defaultCountry: 'FR' }]]))
    // The country picker loads after the first render.
    await waitFor(() => expect(container.querySelectorAll('button').length).toBeGreaterThan(1), { timeout: 10_000 })
    type(/^tel/, '06 12 34 56 78')
    expect(await answers()).toMatchObject({ tel: '+33612345678' })
  })

  it('refuses a malformed email with a message under the field', async () => {
    show(small([['email', 'mail', { required: true }]]))
    type(/^mail/, 'not-an-email')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getByLabelText(/^mail/).getAttribute('aria-invalid')).toBe('true'))
    expect(submitForm).not.toHaveBeenCalled()
  })
})

describe('numbers', () => {
  it('answers number, currency, percentage and slider as numbers', async () => {
    show(
      small([
        ['number', 'count', { integer: true }],
        ['currency', 'price', { currency: 'EUR' }],
        ['percentage', 'part'],
        ['slider', 'level', { minimum: 0, maximum: 10, step: 1 }],
      ]),
    )
    type(/^count/, '3')
    type(/^price/, '19.5')
    type(/^part/, '40')
    fireEvent.change(screen.getByRole('slider', { name: /level/ }), { target: { value: '7' } })
    expect(await answers()).toMatchObject({ count: 3, price: 19.5, part: 40, level: 7 })
  })

  it('keeps a number within its bounds', async () => {
    show(small([['number', 'count', { integer: true, minimum: 1, maximum: 5 }]]))
    type(/^count/, '9')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getByLabelText(/^count/).getAttribute('aria-invalid')).toBe('true'))
  })
})

describe('dates and times', () => {
  it('answers date, time, date and time, a range and a duration', async () => {
    show(
      small([
        ['date', 'day'],
        ['time', 'hour'],
        ['datetime', 'when'],
        ['dateRange', 'stay'],
        ['duration', 'length'],
      ]),
    )
    expect(screen.getByLabelText(/^day/).getAttribute('type')).toBe('date')
    expect(screen.getByLabelText(/^hour/).getAttribute('type')).toBe('time')
    expect(screen.getByLabelText(/^when/).getAttribute('type')).toBe('datetime-local')
    type(/^day/, '2027-03-01')
    type(/^hour/, '09:30')
    type(/^when/, '2027-03-01T10:15')
    const stay = within(screen.getByRole('group', { name: /^stay/ }))
    fireEvent.change(stay.getByLabelText('From'), { target: { value: '2027-04-01' } })
    fireEvent.change(stay.getByLabelText('To'), { target: { value: '2027-04-05' } })
    const length = within(screen.getByRole('group', { name: /^length/ }))
    fireEvent.change(length.getByLabelText('Hours'), { target: { value: '1' } })
    fireEvent.change(length.getByLabelText('Minutes'), { target: { value: '30' } })
    const sent = await answers()
    expect(sent).toMatchObject({ day: '2027-03-01', hour: '09:30:00', stay: { start: '2027-04-01', end: '2027-04-05' }, length: 'PT1H30M' })
    expect(String(sent.when)).toMatch(/^2027-03-01T\d\d:15:00Z$/)
  })
})

describe('choices', () => {
  const options = [
    { value: 'a', label: tr('Apple', 'Pomme') },
    { value: 'b', label: tr('Banana', 'Banane') },
  ]

  it('answers select, multiple select, radio, checkboxes and yes/no', async () => {
    show(
      small([
        ['select', 'one', { options }],
        ['multiSelect', 'many', { options }],
        ['radio', 'pick', { options }],
        ['checkboxes', 'ticks', { options }],
        ['yesNo', 'agree'],
      ]),
    )
    fireEvent.change(screen.getByLabelText(/^one/), { target: { value: 'b' } })
    fireEvent.click(within(screen.getByRole('group', { name: /^many/ })).getByLabelText('Apple'))
    fireEvent.click(within(screen.getByRole('group', { name: /^many/ })).getByLabelText('Banana'))
    fireEvent.click(within(screen.getByRole('group', { name: /^pick/ })).getByLabelText('Apple'))
    fireEvent.click(within(screen.getByRole('group', { name: /^ticks/ })).getByLabelText('Banana'))
    fireEvent.click(within(screen.getByRole('group', { name: /^agree/ })).getByLabelText('Yes'))
    expect(await answers()).toMatchObject({ one: 'b', many: ['a', 'b'], pick: 'a', ticks: ['b'], agree: true })
  })

  it('answers an image choice by its picture', async () => {
    show(small([['imageChoice', 'look', { options: [{ value: 'red', label: tr('Red'), image: 'data:image/png;base64,AA==', alt: tr('Red swatch') }, { value: 'blue', label: tr('Blue') }] }]]))
    expect(screen.getByRole('img', { name: 'Red swatch' })).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /Red/ }))
    expect(await answers()).toMatchObject({ look: 'red' })
  })

  it('searches a searchable select', async () => {
    show(small([['select', 'fruit', { options, searchable: true }]]))
    fireEvent.click(screen.getByRole('combobox', { name: /^fruit/ }))
    fireEvent.click(await listOption('Banana'))
    expect(await answers()).toMatchObject({ fruit: 'b' })
  })

  it("searches a collection's entries on the server", async () => {
    show(small([['collection', 'event', { source: { collection: 'events' } }]]))
    fireEvent.click(screen.getByRole('combobox', { name: /^event/ }))
    expect(await listOption('Open day')).toBeTruthy()
    fireEvent.change(await screen.findByLabelText('Search…'), { target: { value: 'work' } })
    fireEvent.click(await listOption('Workshop'))
    expect(await answers()).toMatchObject({ event: 'evt-2' })
  })

  it('reads its option labels in the form language', () => {
    show(small([['radio', 'pick', { options }]], undefined, {}, 'fr'))
    expect(screen.getByLabelText('Pomme')).toBeTruthy()
  })
})

describe('survey', () => {
  it('answers a rating, an NPS scale and a ranking (the shown order when untouched)', async () => {
    show(
      small([
        ['rating', 'stars'],
        ['scale', 'nps', { nps: true }],
        ['ranking', 'order', { options: [{ value: 'x', label: tr('X') }, { value: 'y', label: tr('Y') }, { value: 'z', label: tr('Z') }] }],
      ]),
    )
    fireEvent.click(screen.getByRole('radio', { name: '2 stars' }))
    expect(within(screen.getByRole('group', { name: /^nps/ })).getAllByRole('radio')).toHaveLength(11)
    fireEvent.click(within(screen.getByRole('group', { name: /^nps/ })).getByRole('radio', { name: /^9/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Z up' }))
    expect(await answers()).toMatchObject({ stars: 2, nps: 9, order: ['x', 'z', 'y'] })
  })
})

describe('people and places', () => {
  it('answers a full name, an address with its country, and a country', async () => {
    show(
      small([
        ['fullName', 'name', { required: true }],
        ['address', 'home'],
        ['country', 'from'],
      ]),
    )
    const name = within(screen.getByRole('group', { name: /^name/ }))
    fireEvent.change(name.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.change(name.getByLabelText(/Last name/), { target: { value: 'Lovelace' } })
    const home = within(screen.getByRole('group', { name: /^home/ }))
    fireEvent.change(home.getAllByLabelText(/^Address/)[0]!, { target: { value: '1 Main St' } })
    fireEvent.change(home.getByLabelText(/^City/), { target: { value: 'Lyon' } })
    fireEvent.change(home.getByLabelText(/^Country/), { target: { value: 'FR' } })
    fireEvent.click(screen.getByRole('combobox', { name: /^from/ }))
    fireEvent.change(await screen.findByLabelText('Search a country'), { target: { value: 'Morocco' } })
    fireEvent.click(await listOption('Morocco'))
    expect(await answers()).toMatchObject({ name: { first: 'Ada', last: 'Lovelace' }, home: { line1: '1 Main St', city: 'Lyon', country: 'FR' }, from: 'MA' })
  })

  it('answers a language by its code', async () => {
    show(small([['language', 'speaks']]))
    fireEvent.click(screen.getByRole('combobox', { name: /^speaks/ }))
    fireEvent.change(await screen.findByLabelText('Search a language'), { target: { value: 'French' } })
    fireEvent.click(await listOption('French'))
    expect(await answers()).toMatchObject({ speaks: 'fr' })
  })

  it('shows the error of a missing part under that part', async () => {
    show(small([['fullName', 'name', { required: true }]]))
    fireEvent.change(screen.getByLabelText(/First name/), { target: { value: 'Ada' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getByLabelText(/Last name/).getAttribute('aria-invalid')).toBe('true'))
    expect(screen.getByLabelText(/First name/).getAttribute('aria-invalid')).toBeNull()
  })

  it('places a map pin from the coordinates, without the map', async () => {
    show(small([['mapPin', 'spot']]))
    type('Latitude', '45.76')
    type('Longitude', '4.84')
    expect(screen.getByRole('application', { name: 'Map: spot' })).toBeTruthy()
    expect(await answers()).toMatchObject({ spot: { lat: 45.76, lng: 4.84 } })
  })
})

describe('consent, hidden and calculated', () => {
  it('requires a consent, with its privacy link in a new tab', async () => {
    show(
      small([['consent', 'terms', { required: true }]], (definition) => {
        definition.schema.properties!.terms!['x-cms'] = { ...definition.schema.properties!.terms!['x-cms'], link: { href: '/privacy', label: tr('Privacy policy') } }
        return definition
      }),
    )
    const link = screen.getByRole('link', { name: /Privacy policy/ })
    expect(link.getAttribute('target')).toBe('_blank')
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getByLabelText(/^terms/).getAttribute('aria-invalid')).toBe('true'))
    fireEvent.click(screen.getByLabelText(/^terms/))
    expect(await answers()).toMatchObject({ terms: true })
  })

  it('never shows a hidden field, and fills it from the URL', async () => {
    window.history.replaceState(null, '', '/forms/small?ref=newsletter')
    show(small([['hidden', 'source', { prefill: { param: 'ref' } }], ['shortText', 'name']]))
    expect(screen.queryByLabelText(/^source/)).toBeNull()
    expect(await answers()).toMatchObject({ source: 'newsletter' })
    window.history.replaceState(null, '', '/')
  })

  it('shows a calculated value read-only, live, and sends it', async () => {
    show(small([['number', 'a'], ['number', 'b'], ['calculated', 'sum', { formula: 'a + b' }]]))
    type(/^a/, '2')
    type(/^b/, '5')
    await waitFor(() => expect(screen.getByRole('status', { name: /sum/ }).textContent).toBe('7'))
    expect(await answers()).toMatchObject({ a: 2, b: 5, sum: 7 })
  })
})
