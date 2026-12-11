/**
 * Conditions, required-when, steps and skip logic, calculations, piping,
 * locale resolution and malicious input, on a definition written by hand
 * (as the JSON tab or another tool would).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { evaluateCondition, formState, stepPath } from './conditions.ts';
import { validateDefinition } from './definition.ts';
import { missingTranslations, pickLocale, translate } from './i18n.ts';
import { pipe, pipedReferences } from './piping.ts';
import { resolveForm } from './resolve.ts';
import { searchText, summarizeAnswers } from './format.ts';
import type { FormDefinition } from './types.ts';
import { validateSubmission } from './validate.ts';

/** A three-step quote request: who, what (with a calculated total), delivery (skipped for pickup). */
const QUOTE: FormDefinition = {
  version: 1,
  defaultLocale: 'en',
  locales: ['en', 'fr'],
  schema: {
    type: 'object',
    properties: {
      name: { type: 'string', maxLength: 100, title: { en: 'Your name', fr: 'Votre nom' }, 'x-cms': { type: 'shortText' } },
      company: { type: 'boolean', title: { en: 'For a company?', fr: 'Pour une entreprise ?' }, 'x-cms': { type: 'yesNo' } },
      vat: { type: 'string', maxLength: 20, title: { en: 'VAT number' }, 'x-cms': { type: 'shortText', messages: { required: { en: 'Companies need a VAT number', fr: 'Il faut un numéro de TVA' } } } },
      plan: {
        type: 'string',
        title: { en: 'Plan', fr: 'Formule' },
        oneOf: [
          { const: 'basic', title: { en: 'Basic', fr: 'Essentiel' } },
          { const: 'pro', title: { en: 'Pro', fr: 'Pro' } },
        ],
        'x-cms': { type: 'radio' },
      },
      quantity: { type: 'integer', minimum: 1, maximum: 1000, title: { en: 'Quantity', fr: 'Quantité' }, 'x-cms': { type: 'number' } },
      express: { type: 'boolean', title: 'Express', 'x-cms': { type: 'yesNo' } },
      total: { type: 'number', readOnly: true, title: { en: 'Total', fr: 'Total' }, 'x-cms': { type: 'calculated', formula: '(plan == "pro" ? 100 : 40) * quantity + (express ? 25 : 0)', display: 'currency', currency: 'EUR' } },
      delivery: { type: 'string', title: { en: 'Delivery', fr: 'Livraison' }, oneOf: [{ const: 'pickup', title: { en: 'Pick-up', fr: 'Retrait' } }, { const: 'ship', title: { en: 'Shipping', fr: 'Envoi' } }], 'x-cms': { type: 'select' } },
      address: { $ref: '#/$defs/cms.address', title: { en: 'Address', fr: 'Adresse' }, 'x-cms': { type: 'address' } },
      notes: { type: 'string', maxLength: 500, title: { en: 'Notes for {{name}}' }, 'x-cms': { type: 'longText' } },
      team: {
        type: 'array',
        maxItems: 3,
        title: 'Team',
        items: {
          type: 'object',
          properties: {
            member: { type: 'string', maxLength: 50, title: 'Member', 'x-cms': { type: 'shortText' } },
            role: { type: 'string', title: 'Role', oneOf: [{ const: 'lead', title: 'Lead' }, { const: 'other', title: 'Other' }], 'x-cms': { type: 'select' } },
            roleOther: { type: 'string', maxLength: 50, title: 'Which role?', 'x-cms': { type: 'shortText' } },
            seats: { type: 'number', readOnly: true, 'x-cms': { type: 'calculated', formula: 'role == "lead" ? 2 : 1' } },
          },
          required: ['member'],
        },
        'x-cms': { type: 'repeater' },
      },
      source: { type: 'string', maxLength: 100, 'x-cms': { type: 'hidden', prefill: { param: 'utm_source' } } },
    },
    required: ['name', 'plan', 'quantity', 'delivery'],
  },
  uischema: {
    type: 'Categorization',
    elements: [
      {
        type: 'Category',
        label: { en: 'You', fr: 'Vous' },
        'x-cms': { id: 'you' },
        elements: [
          { type: 'Control', scope: '#/properties/name' },
          { type: 'Control', scope: '#/properties/company' },
          {
            type: 'Control',
            scope: '#/properties/vat',
            rule: { effect: 'SHOW', condition: { scope: '#/properties/company', schema: { const: true } } },
            'x-cms': { requiredWhen: { scope: '#/properties/company', schema: { const: true } } },
          },
          {
            type: 'Control',
            scope: '#/properties/team',
            options: {
              detail: {
                type: 'VerticalLayout',
                elements: [
                  { type: 'Control', scope: '#/properties/member' },
                  { type: 'Control', scope: '#/properties/role' },
                  { type: 'Control', scope: '#/properties/roleOther', rule: { effect: 'SHOW', condition: { scope: '#/properties/role', schema: { const: 'other' } } } },
                  { type: 'Control', scope: '#/properties/seats' },
                ],
              },
            },
          },
        ],
      },
      {
        type: 'Category',
        label: { en: 'Your order', fr: 'Votre commande' },
        'x-cms': { id: 'order', next: [{ when: { scope: '#/properties/delivery', schema: { const: 'pickup' } }, goto: 'notes' }] },
        elements: [
          { type: 'Control', scope: '#/properties/plan', options: { format: 'radio' } },
          { type: 'Control', scope: '#/properties/quantity' },
          { type: 'Control', scope: '#/properties/express' },
          { type: 'Control', scope: '#/properties/total' },
          { type: 'Control', scope: '#/properties/delivery' },
        ],
      },
      {
        type: 'Category',
        label: { en: 'Delivery', fr: 'Livraison' },
        'x-cms': { id: 'delivery' },
        elements: [{ type: 'Control', scope: '#/properties/address' }],
        rule: { effect: 'HIDE', condition: { scope: '#/properties/delivery', schema: { const: 'pickup' } } },
      },
      {
        type: 'Category',
        label: { en: 'Anything else?', fr: 'Autre chose ?' },
        'x-cms': { id: 'notes' },
        elements: [
          { type: 'Label', text: { en: 'Thanks {{name}}, your total is {{total}}.', fr: 'Merci {{name}}, votre total est de {{total}}.' }, 'x-cms': { widget: 'paragraph' } },
          { type: 'Control', scope: '#/properties/notes' },
        ],
      },
    ],
  },
  settings: { submitLabel: { en: 'Get my quote', fr: 'Obtenir mon devis' } },
};

const base = { name: 'Ada', plan: 'pro', quantity: 2, delivery: 'ship', address: { line1: '1 rue X', city: 'Paris', country: 'FR' } };

describe('definition written by hand', () => {
  it('passes the lint', () => {
    const report = validateDefinition(QUOTE);
    assert.deepEqual(report.errors, []);
    // vat's title has no French: a warning, not an error.
    assert.ok(report.warnings.some((warning) => warning.pointer === '/schema/properties/vat/title' && /fr/.test(warning.message)));
  });
});

describe('locale resolution', () => {
  it('picks the locale, its language, else the default', () => {
    assert.equal(pickLocale(QUOTE, 'fr'), 'fr');
    assert.equal(pickLocale(QUOTE, 'fr-CA'), 'fr');
    assert.equal(pickLocale(QUOTE, 'de'), 'en');
    assert.equal(pickLocale(QUOTE, undefined), 'en');
  });

  it('translates with fallback to the default locale', () => {
    assert.equal(translate({ en: 'Hi', fr: 'Salut' }, 'fr', 'en'), 'Salut');
    assert.equal(translate({ en: 'Hi', fr: '' }, 'fr', 'en'), 'Hi');
    assert.equal(translate({ fr: 'Salut' }, 'de', 'en'), 'Salut');
    assert.equal(translate('Same', 'fr', 'en'), 'Same');
  });

  it('serves plain JSON Schema and UI schema for a locale', () => {
    const fr = resolveForm(QUOTE, 'fr');
    assert.equal(fr.locale, 'fr');
    assert.equal(fr.schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
    assert.equal(fr.schema.properties!.name.title, 'Votre nom');
    assert.equal(fr.schema.properties!.vat.title, 'VAT number');
    assert.equal(fr.schema.properties!.plan.oneOf![0].title, 'Essentiel');
    assert.equal(fr.schema.properties!.vat['x-cms']!.messages!.required, 'Il faut un numéro de TVA');
    assert.equal((fr.uischema as { elements: Array<{ label: string }> }).elements[0].label, 'Vous');
    assert.equal(fr.settings.submitLabel, 'Obtenir mon devis');
    assert.equal(fr.settings.nextLabel, 'Suivant');
    // Built-in composites come along, translated, and objects are closed.
    assert.equal(fr.schema.$defs!['cms.address'].properties!.city.title, 'Ville');
    assert.ok(fr.schema.$defs!['cms.country']);
    assert.equal(fr.schema.additionalProperties, false);
    assert.equal(fr.schema.properties!.team.items!.additionalProperties, false);
    // No translation object is left anywhere.
    assert.ok(!JSON.stringify(fr).includes('"en":'));
    // The stored definition is untouched.
    assert.deepEqual(QUOTE.schema.properties!.name.title, { en: 'Your name', fr: 'Votre nom' });
    assert.equal(resolveForm(QUOTE, 'es').locale, 'en');
  });

  it('lists missing translations', () => {
    const missing = missingTranslations(QUOTE);
    assert.ok(missing.some((item) => item.path.join('.') === 'schema.properties.vat.title' && item.locales[0] === 'fr'));
    assert.ok(missing.some((item) => item.path.join('.') === 'schema.properties.express.title'));
    assert.ok(!missing.some((item) => item.path.join('.') === 'schema.properties.name.title'));
  });
});

describe('conditions', () => {
  it('evaluates JSON Forms conditions', () => {
    assert.equal(evaluateCondition({ scope: '#/properties/a', schema: { const: 1 } }, { a: 1 }), true);
    assert.equal(evaluateCondition({ scope: '#/properties/a', schema: { minimum: 5 } }, {}), true, 'JSON Forms: undefined passes a schema without type');
    assert.equal(evaluateCondition({ scope: '#/properties/a', schema: { minimum: 5 }, failWhenUndefined: true }, {}), false);
    assert.equal(evaluateCondition({ type: 'LEAF', scope: '#/properties/a', expectedValue: 'x' }, { a: 'x' }), true);
    assert.equal(evaluateCondition({ type: 'AND', conditions: [{ scope: '#/properties/a', schema: { const: 1 } }, { scope: '#/properties/b', schema: { const: 2 } }] }, { a: 1, b: 3 }), false);
    assert.equal(evaluateCondition({ type: 'OR', conditions: [{ scope: '#/properties/a', schema: { const: 1 } }, { scope: '#/properties/b', schema: { const: 2 } }] }, { a: 0, b: 2 }), true);
    assert.equal(evaluateCondition({ scope: '#/properties/address/properties/country', schema: { const: 'FR' } }, { address: { country: 'FR' } }), true);
    // Malformed: false, never a throw.
    assert.equal(evaluateCondition({ scope: 'nope', schema: {} } as never, {}), false);
    assert.equal(evaluateCondition(null as never, {}), false);
  });

  it('shows, hides and requires fields', () => {
    const form = resolveForm(QUOTE, 'en');
    let state = formState(form.schema, form.uischema, { company: false });
    assert.equal(state.fields.get('vat')!.visible, false);
    assert.ok(state.hidden.has('vat'));
    state = formState(form.schema, form.uischema, { company: true });
    assert.equal(state.fields.get('vat')!.visible, true);
    assert.equal(state.fields.get('vat')!.required, true);
  });

  it('evaluates conditions inside a repeater against the item', () => {
    const form = resolveForm(QUOTE, 'en');
    const state = formState(form.schema, form.uischema, { team: [{ member: 'A', role: 'lead' }, { member: 'B', role: 'other' }] });
    assert.equal(state.fields.get('team.0.roleOther')!.visible, false);
    assert.equal(state.fields.get('team.1.roleOther')!.visible, true);
    assert.equal(state.fields.get('team.1.roleOther')!.field, 'team.roleOther');
    assert.equal(state.fields.get('team.0.member')!.required, true);
  });
});

describe('steps and skip logic', () => {
  it('goes through every step by default', () => {
    assert.deepEqual(stepPath(QUOTE.uischema, { delivery: 'ship' }), [0, 1, 2, 3]);
  });

  it('jumps forward on a matching rule and passes hidden steps', () => {
    assert.deepEqual(stepPath(QUOTE.uischema, { delivery: 'pickup' }), [0, 1, 3]);
  });

  it('drops answers of steps off the path', () => {
    const form = resolveForm(QUOTE, 'en');
    const result = validateSubmission(form, { ...base, delivery: 'pickup' });
    assert.ok(result.ok, JSON.stringify(result.errors));
    assert.equal(result.data.address, undefined);
    assert.deepEqual(result.hidden, ['address']);
    assert.deepEqual(result.steps, [0, 1, 3]);
  });

  it('reports only the errors of one step with { step }', () => {
    const form = resolveForm(QUOTE, 'en');
    const result = validateSubmission(form, { name: 'Ada' }, { step: 0 });
    assert.ok(result.ok, JSON.stringify(result.errors));
    const second = validateSubmission(form, { name: 'Ada' }, { step: 1 });
    assert.deepEqual(second.errors.map((error) => error.path[0]).sort(), ['delivery', 'plan', 'quantity']);
  });
});

describe('validateSubmission', () => {
  const form = resolveForm(QUOTE, 'en');

  it('accepts a complete submission and recomputes calculations', () => {
    const result = validateSubmission(form, { ...base, express: true, total: 1, team: [{ member: 'A', role: 'lead', seats: 99 }] });
    assert.ok(result.ok, JSON.stringify(result.errors));
    assert.equal(result.data.total, 225);
    assert.deepEqual(result.data.team, [{ member: 'A', role: 'lead', seats: 2 }]);
  });

  it('requires a field when its condition holds, with its own message', () => {
    const result = validateSubmission(form, { ...base, company: true });
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors, [{ path: ['vat'], keyword: 'required', message: 'Companies need a VAT number', name: 'ValidationError' }]);
    assert.ok(validateSubmission(form, { ...base, company: true, vat: 'FR123' }).ok);
  });

  it('drops the answers of hidden fields, even when sent', () => {
    const result = validateSubmission(form, { ...base, company: false, vat: 'FR123', team: [{ member: 'A', role: 'lead', roleOther: 'ghost' }] });
    assert.ok(result.ok, JSON.stringify(result.errors));
    assert.equal(result.data.vat, undefined);
    assert.equal((result.data.team as Array<Record<string, unknown>>)[0].roleOther, undefined);
    assert.deepEqual(result.hidden.sort(), ['team.0.roleOther', 'vat']);
  });

  it('a hidden field cannot drive another condition', () => {
    // `vat` is hidden (company false); a rule on vat must see it as empty.
    const definition = structuredClone(QUOTE);
    (definition.uischema as { elements: Array<{ elements: unknown[] }> }).elements[0].elements.push({
      type: 'Control',
      scope: '#/properties/source',
      rule: { effect: 'SHOW', condition: { scope: '#/properties/vat', schema: { const: 'FR1' }, failWhenUndefined: true } },
    });
    const result = validateSubmission(resolveForm(definition), { ...base, company: false, vat: 'FR1', source: 'ad' });
    assert.equal(result.data.source, undefined);
  });

  it('reports errors per field in the locale, required first', () => {
    const fr = resolveForm(QUOTE, 'fr');
    const result = validateSubmission(fr, { name: 'x'.repeat(101), plan: 'gold', quantity: 0, delivery: 'ship' });
    const byField = Object.fromEntries(result.errors.map((error) => [error.path.join('.'), error]));
    assert.equal(byField.name.keyword, 'maxLength');
    assert.equal(byField.name.message, 'Saisissez au plus 100 caractères.');
    assert.equal(byField.plan.keyword, 'choice');
    assert.equal(byField.plan.message, 'Choisissez une des options.');
    assert.equal(byField.quantity.keyword, 'minimum');
  });

  it('refuses unknown fields', () => {
    const result = validateSubmission(form, { ...base, isAdmin: true });
    assert.equal(result.ok, false);
    assert.deepEqual(result.errors[0].path, ['isAdmin']);
  });

  it('refuses malicious input', () => {
    const cases: unknown[] = [
      null,
      'answers',
      [base],
      JSON.parse('{"name":"Ada","__proto__":{"isAdmin":true}}'),
      { ...base, notes: { constructor: { prototype: { polluted: true } } } },
      { ...base, notes: 'x'.repeat(300 * 1024) },
      { ...base, team: Array.from({ length: 6000 }, () => 'x') },
      { ...base, notes: JSON.parse('['.repeat(40) + ']'.repeat(40)) },
    ];
    for (const input of cases) {
      const result = validateSubmission(form, input);
      assert.equal(result.ok, false, JSON.stringify(input)?.slice(0, 80));
      assert.equal(result.errors[0].keyword, 'limits');
    }
    assert.equal(({} as Record<string, unknown>).isAdmin, undefined);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  it('does not run code from answers in formulas or patterns', () => {
    const result = validateSubmission(form, { ...base, plan: 'pro', quantity: 2, name: '"); process.exit(1); ("', notes: '${process.exit(1)}' });
    assert.ok(result.ok);
    assert.equal(result.data.total, 200);
  });
});

describe('piping', () => {
  const form = resolveForm(QUOTE, 'fr');
  const answers = { name: 'Ada', plan: 'basic', quantity: 3, address: { line1: 'x', city: 'Lyon', country: 'FR' }, team: [{ member: 'A' }] };

  it('replaces references with answers as text', () => {
    assert.equal(pipe('Merci {{name}} !', form, answers), 'Merci Ada !');
    assert.equal(pipe('Formule : {{ plan }}', form, answers), 'Formule : Essentiel');
    assert.equal(pipe('{{address.city}}, {{address.country}}', form, answers), 'Lyon, France');
    assert.equal(pipe('{{team}} membre(s)', form, answers), '1 membre(s)');
    assert.equal(pipe('Hello {{nickname | toi}}', form, answers), 'Hello toi');
    assert.equal(pipe('Hello {{nickname}}!', form, answers), 'Hello !');
    assert.equal(pipe('Literal \\{{name}}', form, answers), 'Literal {{name}}');
  });

  it('keeps answers as plain text (the renderer escapes)', () => {
    assert.equal(pipe('Hi {{name}}', form, { name: '<img src=x onerror=alert(1)>' }), 'Hi <img src=x onerror=alert(1)>');
  });

  it('lists references', () => {
    assert.deepEqual(pipedReferences('{{a}} {{ b.c | x }} \\{{d}} {{a}}'), ['a', 'b.c']);
  });

  it('pipes calculated values once computed (currency in the locale)', () => {
    const en = resolveForm(QUOTE, 'en');
    const { data } = validateSubmission(en, { ...base, plan: 'basic', quantity: 3 });
    assert.equal(pipe('Total: {{total}}', en, data), 'Total: €120.00');
  });
});

describe('answers as text', () => {
  it('summarizes and builds the search text', () => {
    const form = resolveForm(QUOTE, 'en');
    const { data } = validateSubmission(form, { ...base, company: true, vat: 'FR1' });
    const rows = summarizeAnswers(form, data);
    assert.deepEqual(rows.slice(0, 3).map((row) => [row.label, row.text]), [
      ['Your name', 'Ada'],
      ['For a company?', 'Yes'],
      ['VAT number', 'FR1'],
    ]);
    const text = searchText(form, data);
    assert.match(text, /Pro/);
    assert.match(text, /1 rue X, Paris, France/);
  });
});
