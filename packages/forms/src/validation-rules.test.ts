/**
 * The builder's validation rules as a submission meets them: lengths,
 * patterns, numbers, choices, repeatable groups and date limits (fixed or
 * relative to today), each with the built-in message or the field's own
 * `x-cms.messages` in the form's locale.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addField, createDefinition, updateFieldSchema } from './builder.ts';
import { validateDefinition } from './definition.ts';
import { resolveForm } from './resolve.ts';
import type { FormDefinition, JsonSchema } from './types.ts';
import { resolveDateLimit, validateSubmission } from './validate.ts';

const TODAY = '2026-06-15';

function form(type: Parameters<typeof addField>[1], patch: Partial<JsonSchema>, options: Parameters<typeof addField>[2] = {}): FormDefinition {
  const definition = createDefinition({ locales: ['en', 'fr'] });
  const added = addField(definition, type, { name: 'answer', label: { en: 'Answer', fr: 'Réponse' }, ...options });
  return updateFieldSchema(added.definition, added.path, patch);
}

/** The errors of one answer, as `keyword: message`, in a locale. */
function check(definition: FormDefinition, answer: unknown, locale = 'en'): string[] {
  assert.deepEqual(validateDefinition(definition).errors, []);
  const result = validateSubmission(resolveForm(definition, locale), answer === undefined ? {} : { answer }, { today: TODAY });
  return result.errors.map((error) => `${error.path.join('.')} ${error.keyword}: ${error.message}`);
}

describe('validation rules with custom messages', () => {
  it('pattern: refuses what does not match, with the message of the locale', () => {
    const definition = form('shortText', { pattern: '^[0-9]{14}$', 'x-cms': { messages: { pattern: { en: 'Enter a valid SIRET number', fr: 'Saisissez un numéro SIRET valide' } } } });
    assert.deepEqual(check(definition, '123'), ['answer pattern: Enter a valid SIRET number']);
    assert.deepEqual(check(definition, '123', 'fr'), ['answer pattern: Saisissez un numéro SIRET valide']);
    assert.deepEqual(check(definition, '73282932000074'), []);
  });

  it('pattern: unanchored patterns match anywhere (JSON Schema), unicode classes work (u flag)', () => {
    assert.deepEqual(check(form('shortText', { pattern: '[0-9]{5}' }), 'abc12345xyz'), []);
    assert.deepEqual(check(form('shortText', { pattern: "^[\\p{L} '-]+$" }), 'Éloïse'), []);
    assert.equal(check(form('shortText', { pattern: "^[\\p{L} '-]+$" }), 'R2D2').length, 1);
  });

  it('lengths, numbers, choices and groups, built-in or custom', () => {
    const text = form('shortText', { minLength: 3, maxLength: 5, 'x-cms': { messages: { minLength: { en: 'Too short', fr: 'Trop court' } } } });
    assert.deepEqual(check(text, 'ab', 'fr'), ['answer minLength: Trop court']);
    assert.deepEqual(check(text, 'abcdef'), ['answer maxLength: Enter at most 5 characters.']);
    const number = form('number', { minimum: 1, maximum: 10, multipleOf: 0.5, 'x-cms': { messages: { maximum: { en: 'Ten at most' } } } });
    assert.deepEqual(check(number, 11), ['answer maximum: Ten at most']);
    assert.deepEqual(check(number, 11, 'fr'), ['answer maximum: Ten at most']);
    assert.deepEqual(check(number, 0), ['answer minimum: Enter 1 or more.']);
    assert.deepEqual(check(number, 2.25), ['answer multipleOf: Enter a multiple of 0.5.']);
    const choices = form('checkboxes', { minItems: 2, 'x-cms': { messages: { minItems: { en: 'Pick two' } } } }, { options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }] });
    assert.deepEqual(check(choices, ['a']), ['answer minItems: Pick two']);
    assert.deepEqual(check(choices, ['a', 'b']), []);
  });

  it('required: the custom message per locale', () => {
    const definition = form('shortText', { 'x-cms': { messages: { required: { en: 'We need this', fr: 'Il nous le faut' } } } }, { required: true });
    assert.deepEqual(check(definition, undefined, 'fr'), ['answer required: Il nous le faut']);
  });
});

describe('date limits', () => {
  it('resolves fixed and relative limits', () => {
    assert.equal(resolveDateLimit('today', TODAY), '2026-06-15');
    assert.equal(resolveDateLimit('today+30', TODAY), '2026-07-15');
    assert.equal(resolveDateLimit('today-15', TODAY), '2026-05-31');
    assert.equal(resolveDateLimit('2026-01-02', TODAY), '2026-01-02');
    assert.equal(resolveDateLimit('tomorrow', TODAY), null);
    assert.equal(resolveDateLimit(undefined, TODAY), null);
  });

  it('a date before minDate or after maxDate is refused, with a custom message per locale', () => {
    const definition = form('date', { 'x-cms': { minDate: 'today', maxDate: 'today+30', messages: { minDate: { en: 'Not in the past', fr: 'Pas dans le passé' } } } });
    assert.deepEqual(check(definition, '2026-06-14'), ['answer minDate: Not in the past']);
    assert.deepEqual(check(definition, '2026-06-14', 'fr'), ['answer minDate: Pas dans le passé']);
    assert.deepEqual(check(definition, '2026-07-16'), ['answer maxDate: Choose a date on or before 2026-07-15.']);
    assert.deepEqual(check(definition, '2026-07-16', 'fr'), ['answer maxDate: Choisissez une date jusqu’au 2026-07-15 au plus tard.']);
    assert.deepEqual(check(definition, '2026-06-15'), []);
  });

  it('datetimes compare their day; ranges check both ends and their order', () => {
    assert.deepEqual(check(form('datetime', { 'x-cms': { minDate: '2026-06-01' } }), '2026-05-31T23:00:00Z'), ['answer minDate: Choose a date on or after 2026-06-01.']);
    const range = form('dateRange', { 'x-cms': { maxDate: '2026-12-31' } });
    assert.deepEqual(check(range, { start: '2026-12-01', end: '2027-01-02' }), ['answer.end maxDate: Choose a date on or before 2026-12-31.']);
    assert.deepEqual(check(range, { start: '2026-12-10', end: '2026-12-01' }), ['answer.end dateRange: The end date must be on or after the start date.']);
  });

  it('the definition check refuses malformed limits and a max before the min', () => {
    const errors = (patch: Record<string, unknown>) => validateDefinition(form('date', { 'x-cms': patch })).errors.map((error) => error.message);
    assert.match(errors({ minDate: 'tomorrow' })[0], /minDate must be a date/);
    assert.match(errors({ minDate: '2026-02-01', maxDate: '2026-01-01' })[0], /maxDate is before minDate/);
    assert.deepEqual(errors({ minDate: 'today-7', maxDate: '2030-01-01' }), []);
  });
});
