/**
 * Every field type: created by the builder, resolved, then a good and a bad
 * answer through validateSubmission.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addField, createDefinition, type AddFieldOptions } from './builder.ts';
import { validateDefinition } from './definition.ts';
import { createField, fieldTypeOf } from './fields.ts';
import { formatAnswer } from './format.ts';
import { resolveForm } from './resolve.ts';
import { DATA_FIELD_TYPES, type DataFieldType } from './types.ts';
import { validateSubmission } from './validate.ts';

const REF = 'a'.repeat(32);
const DOC = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello ', marks: [{ type: 'bold' }] }, { type: 'text', text: 'world' }] }] };

interface Case {
  options?: AddFieldOptions;
  good: unknown[];
  bad: unknown[];
  text?: [unknown, string];
}

const CASES: Record<DataFieldType, Case> = {
  shortText: { good: ['Ada'], bad: [42, 'x'.repeat(201)], text: ['Ada', 'Ada'] },
  longText: { good: ['Line one\nLine two'], bad: [['x'], 'x'.repeat(5001)] },
  richText: {
    good: [DOC],
    bad: ['<b>html</b>', { type: 'doc', content: [{ type: 'script' }] }, { type: 'doc', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }],
    text: [DOC, 'Hello world'],
  },
  email: { good: ['ada@example.com'], bad: ['not-an-email', 'a@b'] },
  phone: { good: ['+33612345678'], bad: ['0612345678', '+0123', '+33 6 12'] },
  url: { good: ['https://example.com/a?b=c'], bad: ['javascript:alert(1)', 'ftp://example.com', 'example.com'] },
  password: { good: ['correct horse battery'], bad: ['short'], text: ['secret', '••••••'] },
  number: { options: { minimum: 0, maximum: 10 }, good: [0, 3.5, 10], bad: [-1, 11, '5'] },
  currency: { good: [19.99, 0, 1000], bad: [-5, 1.234] },
  slider: { options: { minimum: 0, maximum: 10, step: 2 }, good: [0, 4, 10], bad: [3, 12] },
  percentage: { good: [0, 55.5, 100], bad: [101, -1] },
  date: { good: ['2026-12-11'], bad: ['11/12/2026', '2026-13-01'] },
  time: { good: ['09:30', '23:59:59'], bad: ['24:00', '9:30'] },
  datetime: { good: ['2026-12-11T09:30:00Z', '2026-12-11T09:30:00+01:00'], bad: ['2026-12-11 09:30'] },
  dateRange: { good: [{ start: '2026-01-01', end: '2026-01-05' }], bad: [{ start: '2026-01-05', end: '2026-01-01' }, { start: '2026-01-01' }] },
  duration: { good: ['PT1H30M', 'P2D'], bad: ['90 minutes'] },
  select: {
    options: { options: [{ value: 'a', label: { en: 'Apple', fr: 'Pomme' } }, { value: 'b', label: 'B' }] },
    good: ['a', 'b'],
    bad: ['c', ['a']],
    text: ['a', 'Apple'],
  },
  multiSelect: {
    options: { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], maxItems: 1 },
    good: [['a'], ['b']],
    bad: [['a', 'b'], ['c'], 'a'],
  },
  radio: { options: { options: [{ value: 'yes', label: 'Yes' }], allowOther: true }, good: ['yes', 'Something else'], bad: [5, 'x'.repeat(201)] },
  checkboxes: { options: { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }, good: [['a', 'b']], bad: [['a', 'a'], ['z']], text: [['a', 'b'], 'A, B'] },
  yesNo: { good: [true, false], bad: ['yes'], text: [true, 'Yes'] },
  collection: { options: { source: { collection: 'events' } }, good: ['abc123'], bad: [12, 'x'.repeat(101)] },
  imageChoice: { options: { options: [{ value: 'red', label: 'Red', image: 'https://example.com/red.png' }] }, good: ['red'], bad: ['blue'] },
  rating: { good: [1, 5], bad: [0, 6, 2.5] },
  scale: { options: { nps: true }, good: [0, 10], bad: [11, -1] },
  matrix: {
    options: { rows: [{ value: 'speed', label: 'Speed' }, { value: 'price', label: 'Price' }], columns: [{ value: 'good', label: 'Good' }, { value: 'bad', label: 'Bad' }] },
    good: [{ speed: 'good', price: 'bad' }],
    bad: [{ speed: 'meh' }, { other: 'good' }],
    text: [{ speed: 'good' }, 'Speed: Good'],
  },
  ranking: { options: { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }, good: [['b', 'a']], bad: [['a'], ['a', 'a'], ['a', 'c']], text: [['b', 'a'], '1. B, 2. A'] },
  fullName: { good: [{ first: 'Ada', last: 'Lovelace' }], bad: [{ first: 'Ada' }, { first: 'Ada', last: 'L', title: 'x' }], text: [{ first: 'Ada', last: 'Lovelace' }, 'Ada Lovelace'] },
  address: { good: [{ line1: '1 rue de Rivoli', city: 'Paris', postalCode: '75001', country: 'FR' }], bad: [{ line1: 'x', city: 'y', country: 'XX' }, { line1: 'x', country: 'FR' }] },
  country: { good: ['MA', 'FR'], bad: ['ZZ', 'fr'], text: ['FR', 'France'] },
  language: { good: ['fr', 'ar'], bad: ['xx', 'FR'] },
  file: { options: { maxItems: 2 }, good: [[REF], [REF, 'b'.repeat(32)]], bad: [['short'], [REF, REF.replace('a', 'c'), 'd'.repeat(32)]] },
  imageCapture: { good: [[REF]], bad: [REF] },
  signature: { good: [REF], bad: [[REF], 'data:image/png;base64,AAAA'] },
  mapPin: { good: [{ lat: 48.85, lng: 2.35 }], bad: [{ lat: 91, lng: 0 }, { lat: 1 }] },
  color: { good: ['#ff00aa'], bad: ['red', '#fff'] },
  consent: { options: { required: true }, good: [true], bad: [false] },
  hidden: { good: ['newsletter'], bad: [{ a: 1 }] },
  calculated: { options: { formula: '2 + 3' }, good: [], bad: [] },
  repeater: { good: [[]], bad: [[{ unknown: 1 }], 'x'] },
};

function formWith(type: DataFieldType, options: AddFieldOptions = {}) {
  const { definition } = addField(createDefinition({ locales: ['en', 'fr'] }), type, { name: 'answer', label: { en: 'Answer', fr: 'Réponse' }, ...options });
  return definition;
}

describe('every field type', () => {
  it('covers all of DATA_FIELD_TYPES', () => {
    assert.deepEqual(Object.keys(CASES).sort(), [...DATA_FIELD_TYPES].sort());
  });

  for (const type of DATA_FIELD_TYPES) {
    describe(type, () => {
      const testCase = CASES[type];
      const definition = formWith(type, testCase.options);
      const form = resolveForm(definition, 'en');

      it('is a valid definition, read back as its type', () => {
        const report = validateDefinition(definition);
        assert.deepEqual(report.errors, []);
        assert.equal(fieldTypeOf(definition.schema.properties!.answer), type);
      });

      for (const good of testCase.good) {
        it(`accepts ${JSON.stringify(good).slice(0, 60)}`, () => {
          const result = validateSubmission(form, { answer: good });
          assert.deepEqual(result.errors, []);
          assert.ok(result.ok);
        });
      }
      for (const bad of testCase.bad) {
        it(`refuses ${JSON.stringify(bad).slice(0, 60)}`, () => {
          const result = validateSubmission(form, { answer: bad });
          assert.equal(result.ok, false, JSON.stringify(result.data));
          assert.equal(result.errors[0].path[0], 'answer');
          assert.ok(result.errors[0].message.length > 0);
        });
      }
      if (testCase.text) {
        it('formats as text', () => {
          const [value, expected] = testCase.text!;
          assert.equal(formatAnswer(type, form.schema.properties!.answer, value, 'en'), expected);
        });
      }
    });
  }

  it('a required field must be answered (and a required consent given)', () => {
    for (const type of ['shortText', 'select', 'file', 'fullName', 'matrix', 'consent'] as const) {
      const form = resolveForm(formWith(type, { required: true }), 'en');
      const result = validateSubmission(form, {});
      assert.equal(result.ok, false, type);
      assert.equal(result.errors[0].keyword, 'required', type);
    }
    const consent = resolveForm(formWith('consent', { required: true }), 'fr');
    assert.equal(validateSubmission(consent, { answer: false }).errors[0].message, 'Veuillez accepter pour continuer.');
  });

  it('a calculated field ignores what the visitor sends and is recomputed', () => {
    const form = resolveForm(formWith('calculated', { formula: '2 + 3' }), 'en');
    const result = validateSubmission(form, { answer: 999 });
    assert.ok(result.ok);
    assert.equal(result.data.answer, 5);
  });

  it('lists file references, collection answers and passwords for the server', () => {
    let definition = formWith('file');
    definition = addField(definition, 'collection', { name: 'event', source: { collection: 'events' } }).definition;
    definition = addField(definition, 'password', { name: 'pin', pin: true }).definition;
    const result = validateSubmission(resolveForm(definition), { answer: [REF], event: 'doc1', pin: '1234' });
    assert.ok(result.ok, JSON.stringify(result.errors));
    assert.deepEqual(result.files, [{ path: 'answer', field: 'answer', refs: [REF], accept: ['application/pdf', 'image/jpeg', 'image/png'], maxFileSize: 10 * 1024 * 1024 }]);
    assert.deepEqual(result.collections, [{ path: 'event', field: 'event', value: 'doc1', source: { collection: 'events' } }]);
    assert.deepEqual(result.passwords, ['pin']);
  });

  it('trims text answers and drops empty ones; keeps rich text and passwords as typed', () => {
    let definition = formWith('shortText');
    definition = addField(definition, 'email', { name: 'email' }).definition;
    definition = addField(definition, 'password', { name: 'secret' }).definition;
    const result = validateSubmission(resolveForm(definition), { answer: '  Ada  ', email: '', secret: '  spaced pass  ' });
    assert.ok(result.ok, JSON.stringify(result.errors));
    assert.deepEqual(result.data, { answer: 'Ada', secret: '  spaced pass  ' });
  });
});

it('keeps prefill on any field type, not only hidden ones', () => {
  assert.deepEqual(createField('email', { prefill: { profile: 'email' } }).schema['x-cms']?.prefill, { profile: 'email' });
  assert.deepEqual(createField('shortText', { prefill: { param: 'ref' } }).schema['x-cms']?.prefill, { param: 'ref' });
  assert.equal(createField('shortText').schema['x-cms']?.prefill, undefined);
});
