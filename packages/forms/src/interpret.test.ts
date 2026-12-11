/** The schema interpreter (no code generation) agrees with Ajv on what form definitions use. */
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';

import { getAjv, setCodegen } from './ajv.ts';
import { addField, createDefinition, condition, setRule } from './builder.ts';
import { interpretSchema } from './interpret.ts';
import { resolveForm } from './resolve.ts';
import { validateSubmission } from './validate.ts';

const errorsOf = (list: Array<{ keyword: string; instancePath: string }> | null | undefined) => (list ?? []).map((item) => `${item.instancePath} ${item.keyword}`).sort();

const CASES: Array<{ schema: object; data: unknown[] }> = [
  { schema: { type: 'string', minLength: 2, maxLength: 4, pattern: '^[a-z]+$' }, data: ['ab', 'a', 'abcde', 'AB', 3, 'é'] },
  { schema: { type: 'string', format: 'email' }, data: ['a@b.co', 'nope'] },
  { schema: { type: 'string', format: 'date' }, data: ['2026-12-11', '2026-13-01'] },
  { schema: { type: 'string', format: 'time' }, data: ['09:30', '25:00'] },
  { schema: { type: 'string', format: 'uri' }, data: ['https://example.com/x', 'not a uri'] },
  { schema: { type: 'number', minimum: 1, maximum: 10, multipleOf: 0.01 }, data: [5, 0, 11, 19.99, 1.001, '5'] },
  { schema: { type: 'integer', exclusiveMinimum: 0 }, data: [1, 0, 1.5] },
  { schema: { oneOf: [{ const: 'a', title: 'A' }, { const: 'b', title: 'B' }] }, data: ['a', 'c'] },
  { schema: { anyOf: [{ oneOf: [{ const: 'a' }] }, { type: 'string', maxLength: 3 }] }, data: ['a', 'zz', 'long one'] },
  { schema: { type: 'array', items: { oneOf: [{ const: 'x' }, { const: 'y' }] }, uniqueItems: true, minItems: 1, maxItems: 2 }, data: [['x'], [], ['x', 'x'], ['x', 'z'], ['x', 'y', 'x']] },
  { schema: { type: 'array', contains: { const: 'x' } }, data: [['x'], ['y']] },
  {
    schema: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'boolean' } }, required: ['a'], additionalProperties: false },
    data: [{ a: 'x' }, {}, { a: 'x', c: 1 }, { a: 1, b: 'no' }, null],
  },
  { schema: { $defs: { point: { type: 'object', properties: { lat: { type: 'number', minimum: -90 } }, required: ['lat'] } }, $ref: '#/$defs/point' }, data: [{ lat: 1 }, { lat: -100 }, {}] },
  { schema: { not: { const: 'web' } }, data: ['web', 'app'] },
  { schema: { type: 'boolean', const: true }, data: [true, false] },
  { schema: { if: { properties: { k: { const: 1 } } }, then: { required: ['v'] } }, data: [{ k: 1 }, { k: 1, v: 2 }, { k: 2 }] },
];

describe('interpretSchema', () => {
  for (const { schema, data } of CASES) {
    it(`agrees with Ajv: ${JSON.stringify(schema).slice(0, 80)}`, () => {
      const ajv = getAjv().compile(schema);
      const own = interpretSchema(schema);
      for (const value of data) {
        assert.equal(own(value), ajv(value), `valid? ${JSON.stringify(value)}`);
        assert.deepEqual(errorsOf(own.errors), errorsOf(ajv.errors), `errors of ${JSON.stringify(value)}`);
      }
    });
  }
});

describe('validateSubmission without code generation (a CSP without unsafe-eval)', () => {
  after(() => setCodegen(undefined));

  it('gives the same result, conditions included', () => {
    let definition = createDefinition({ locales: ['en', 'fr'] });
    definition = addField(definition, 'yesNo', { name: 'callback', label: 'Callback?', required: true }).definition;
    const phone = addField(definition, 'shortText', { name: 'phone', label: 'Phone', required: true });
    definition = setRule(phone.definition, phone.elementPath, { effect: 'SHOW', condition: condition('callback', 'isTrue') });
    definition = addField(definition, 'email', { name: 'email', label: 'Email' }).definition;
    const form = resolveForm(definition, 'fr');
    const answers = [{ callback: true }, { callback: false, phone: 'dropped' }, { callback: true, phone: '0612', email: 'nope' }, {}];
    const run = () => answers.map((value) => {
      const result = validateSubmission(form, value);
      return { ok: result.ok, data: result.data, errors: result.errors.map((error) => `${error.path.join('.')}: ${error.message}`) };
    });
    setCodegen(true);
    const withAjv = run();
    setCodegen(false);
    assert.deepEqual(run(), withAjv);
    assert.equal(withAjv[1].ok, true);
    assert.deepEqual(withAjv[1].data, { callback: false });
  });
});
