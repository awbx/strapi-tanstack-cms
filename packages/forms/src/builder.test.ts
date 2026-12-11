import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addElement,
  addField,
  addStep,
  BuilderError,
  changeFieldType,
  condition,
  createDefinition,
  deleteField,
  describeCondition,
  findReferences,
  getOptions,
  moveElement,
  nameFromLabel,
  removeElement,
  removeStep,
  renameField,
  setFieldText,
  setMatrix,
  setOptions,
  setRequired,
  setRequiredWhen,
  setRule,
  setStepNext,
  setText,
  updateFieldSchema,
} from './builder.ts';
import { evaluateCondition } from './conditions.ts';
import { validateDefinition } from './definition.ts';
import { resolveForm } from './resolve.ts';
import type { FormDefinition } from './types.ts';
import { validateSubmission } from './validate.ts';
import { elementAt, listFields } from './walk.ts';

const names = (definition: FormDefinition) => Object.keys(definition.schema.properties ?? {});
const scopes = (definition: FormDefinition) => JSON.stringify(definition.uischema).match(/#\/properties\/[A-Za-z0-9_]+/g) ?? [];

function sample() {
  let definition = createDefinition({ locales: ['en', 'fr'] });
  definition = addField(definition, 'shortText', { label: { en: 'First name', fr: 'Prénom' }, required: true }).definition;
  definition = addField(definition, 'email', { label: 'Email' }).definition;
  definition = addField(definition, 'select', { name: 'plan', label: 'Plan', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }).definition;
  return definition;
}

describe('builder', () => {
  it('creates an empty, valid form', () => {
    const definition = createDefinition({ locales: ['fr', 'en'], defaultLocale: 'en' });
    assert.deepEqual(definition.locales, ['en', 'fr']);
    assert.ok(validateDefinition(definition).ok);
    // An empty form's first step is the only step.
    const stepped = addStep(definition, { id: 'first', label: { en: 'One', fr: 'Un' } }).definition;
    assert.deepEqual(stepped.uischema, { type: 'Categorization', elements: [{ type: 'Category', label: { en: 'One', fr: 'Un' }, elements: [], 'x-cms': { id: 'first' } }] });
  });

  it('names fields from labels, uniquely', () => {
    assert.equal(nameFromLabel('Your e-mail address'), 'yourEMailAddress');
    assert.equal(nameFromLabel('Prénom'), 'prenom');
    assert.equal(nameFromLabel('2nd choice'), 'field2ndChoice');
    let definition = sample();
    definition = addField(definition, 'shortText', { label: 'First name' }).definition;
    assert.deepEqual(names(definition), ['firstName', 'email', 'plan', 'firstName2']);
    assert.throws(() => addField(definition, 'email', { name: 'email' }), BuilderError);
    assert.throws(() => addField(definition, 'email', { name: '1bad' }), /not a valid field name/);
  });

  it('adds fields to the schema, required and the layout together, without changing its input', () => {
    const before = sample();
    const frozen = JSON.stringify(before);
    const { definition, path, elementPath } = addField(before, 'phone', { label: 'Phone', required: true, index: 1 });
    assert.equal(JSON.stringify(before), frozen);
    assert.equal(path, 'phone');
    assert.deepEqual(elementPath, [1]);
    assert.deepEqual(names(definition), ['firstName', 'phone', 'email', 'plan']);
    assert.deepEqual(definition.schema.required, ['firstName', 'phone']);
    assert.deepEqual(scopes(definition), ['#/properties/firstName', '#/properties/phone', '#/properties/email', '#/properties/plan']);
    assert.ok(validateDefinition(definition).ok);
  });

  it('adds composites with their $defs, hidden fields without a Control', () => {
    let { definition } = addField(sample(), 'address', { label: 'Address' });
    assert.ok(definition.schema.$defs!['cms.address']);
    assert.ok(definition.schema.$defs!['cms.country']);
    definition = addField(definition, 'hidden', { name: 'utm', prefill: { param: 'utm_source' } }).definition;
    assert.ok(names(definition).includes('utm'));
    assert.ok(!scopes(definition).includes('#/properties/utm'));
    assert.ok(validateDefinition(definition).ok);
  });

  it('adds fields inside a repeater (item properties) and refuses nested repeaters', () => {
    let { definition, elementPath } = addField(sample(), 'repeater', { name: 'attendees', label: 'Attendees' });
    const inside = addField(definition, 'email', { name: 'email', parent: elementPath, required: true });
    definition = inside.definition;
    assert.equal(inside.path, 'attendees.email');
    assert.deepEqual(inside.elementPath, [...elementPath!, 'detail', 0]);
    assert.deepEqual(definition.schema.properties!.attendees.items!.required, ['email']);
    assert.ok(definition.schema.properties!.email, 'the root email stays');
    assert.throws(() => addField(definition, 'repeater', { parent: elementPath }), /cannot hold another repeater/);
    const result = validateSubmission(resolveForm(definition), { firstName: 'A', attendees: [{ email: 'x@example.com' }, {}] });
    assert.deepEqual(result.errors.map((error) => error.path.join('.')), ['attendees.1.email']);
  });

  it('adds structure elements, sections and steps', () => {
    let definition = sample();
    definition = addElement(definition, 'heading', { text: { en: 'About you', fr: 'Vous' }, index: 0 }).definition;
    const section = addElement(definition, 'section', { text: 'Contact' });
    definition = section.definition;
    definition = addField(definition, 'phone', { name: 'phone', parent: section.elementPath }).definition;
    definition = addElement(definition, 'divider').definition;
    assert.deepEqual(elementAt(definition.uischema, [0]), { type: 'Label', text: { en: 'About you', fr: 'Vous' }, 'x-cms': { widget: 'heading', level: 2 } });
    assert.deepEqual(listFields(definition).map((field) => field.path), ['firstName', 'email', 'plan', 'phone']);
    const stepped = addStep(definition, { label: 'Second', id: 'second' });
    assert.equal(stepped.definition.uischema.type, 'Categorization');
    assert.deepEqual(stepped.elementPath, [1]);
    const steps = (stepped.definition.uischema as { elements: Array<{ elements: unknown[]; 'x-cms': { id: string } }> }).elements;
    assert.equal(steps[0].elements.length, 6);
    assert.equal(steps[1]['x-cms'].id, 'second');
    // New fields go to the last step by default.
    const added = addField(stepped.definition, 'number', { name: 'age' });
    assert.deepEqual(added.elementPath, [1, 0]);
    assert.equal(listFields(added.definition).find((field) => field.name === 'age')!.step, 1);
    assert.ok(validateDefinition(added.definition).ok, JSON.stringify(validateDefinition(added.definition).errors));
    // Removing a step moves its elements back; one step left: a one-page form again.
    const back = removeStep(added.definition, 1);
    assert.equal(back.uischema.type, 'VerticalLayout');
    assert.deepEqual(listFields(back).map((field) => field.path), ['firstName', 'email', 'plan', 'phone', 'age']);
  });

  it('moves elements and keeps the schema order in step', () => {
    let definition = sample();
    definition = moveElement(definition, [2], { parent: [], index: 0 }).definition;
    assert.deepEqual(names(definition), ['plan', 'firstName', 'email']);
    assert.throws(() => moveElement(definition, [0], { parent: [0], index: 0 }), BuilderError);
  });

  it('moves a field into and out of a repeater with its required flag', () => {
    let { definition, elementPath } = addField(sample(), 'repeater', { name: 'team' });
    const moved = moveElement(definition, [0], { parent: elementPath!, index: 0 });
    definition = moved.definition;
    assert.ok(!names(definition).includes('firstName'));
    assert.ok(definition.schema.properties!.team.items!.properties!.firstName);
    assert.deepEqual(definition.schema.properties!.team.items!.required, ['firstName']);
    assert.deepEqual(definition.schema.required, []);
    assert.deepEqual(moved.elementPath, [2, 'detail', 0]);
    definition = moveElement(definition, moved.elementPath, { parent: [], index: 0 }).definition;
    assert.deepEqual(names(definition), ['firstName', 'email', 'plan', 'team']);
    assert.deepEqual(definition.schema.required, ['firstName']);
  });

  it('removes elements with the fields they hold', () => {
    let definition = sample();
    const section = addElement(definition, 'section', { text: 'More' });
    definition = addField(section.definition, 'phone', { name: 'phone', parent: section.elementPath }).definition;
    const removed = removeElement(definition, section.elementPath);
    assert.deepEqual(removed.removedFields, ['phone']);
    assert.deepEqual(names(removed.definition), ['firstName', 'email', 'plan']);
  });

  it('finds references and deletes a field, optionally with the rules that test it', () => {
    let definition = sample();
    definition = setRule(definition, [1], { effect: 'SHOW', condition: condition('plan', 'equals', 'b') });
    definition = setRequiredWhen(definition, [0], condition('plan', 'in', ['a']));
    definition = addField(definition, 'calculated', { name: 'price', formula: 'plan == "b" ? 10 : 5' }).definition;
    definition = setText(definition, ['schema', 'properties', 'email', 'title'], 'en', 'Email for plan {{plan}}');
    const references = findReferences(definition, 'plan');
    assert.deepEqual(references.map((reference) => reference.kind).sort(), ['formula', 'requiredWhen', 'rule', 'text']);
    const kept = deleteField(definition, 'plan');
    assert.ok(kept.definition.uischema.elements.some((element) => element.rule), 'rules kept by default');
    assert.equal(validateDefinition(kept.definition).ok, false);
    const cleaned = deleteField(definition, 'plan', { removeReferences: true });
    assert.ok(!JSON.stringify(cleaned.definition.uischema).includes('#/properties/plan'));
    assert.ok(!names(cleaned.definition).includes('plan'));
  });

  it('renames a field everywhere', () => {
    let { definition, elementPath } = addField(sample(), 'repeater', { name: 'team' });
    definition = addField(definition, 'number', { name: 'seats', parent: elementPath }).definition;
    definition = addField(definition, 'calculated', { name: 'total', formula: 'sum(team.seats) * 2', parent: elementPath }).definition;
    definition = addField(definition, 'calculated', { name: 'grand', formula: 'sum(team.seats) + count(plan)' }).definition;
    definition = setRule(definition, [1], { effect: 'HIDE', condition: condition('plan', 'equals', 'a') });
    definition = setText(definition, ['schema', 'properties', 'email', 'title'], 'fr', 'Courriel ({{plan}})');
    definition = renameField(definition, 'plan', 'offer');
    assert.deepEqual(names(definition).slice(0, 3), ['firstName', 'email', 'offer']);
    assert.ok(JSON.stringify(definition.uischema).includes('#/properties/offer'));
    assert.ok(!JSON.stringify(definition).includes('#/properties/plan'));
    assert.equal(definition.schema.properties!.grand['x-cms']!.formula, 'sum(team.seats) + count(offer)');
    assert.deepEqual(definition.schema.properties!.email.title, { en: 'Email', fr: 'Courriel ({{offer}})' });
    definition = renameField(definition, 'team.seats', 'places');
    assert.equal(definition.schema.properties!.grand['x-cms']!.formula, 'sum(team.places) + count(offer)');
    assert.equal(definition.schema.properties!.team.items!.properties!.total['x-cms']!.formula, 'sum(team.places) * 2');
    assert.ok(JSON.stringify(definition.uischema).includes('#/properties/places'));
    const report = validateDefinition(definition);
    assert.deepEqual(report.errors, []);
    assert.throws(() => renameField(definition, 'offer', 'email'), /already named/);
  });

  it('edits texts per locale, options, required, matrix and type', () => {
    let definition = sample();
    definition = setFieldText(definition, 'email', 'title', 'fr', 'Courriel');
    assert.deepEqual(definition.schema.properties!.email.title, { en: 'Email', fr: 'Courriel' });
    definition = setFieldText(definition, 'email', 'placeholder', 'en', 'you@example.com');
    assert.deepEqual((elementAt(definition.uischema, [1]) as { 'x-cms': unknown })['x-cms'], { placeholder: { en: 'you@example.com' } });
    definition = setOptions(definition, 'plan', [{ value: 'x', label: { en: 'X', fr: 'X fr' } }]);
    assert.deepEqual(getOptions(definition, 'plan'), [{ value: 'x', label: { en: 'X', fr: 'X fr' } }]);
    assert.throws(() => setOptions(definition, 'plan', [{ value: 'x', label: 'a' }, { value: 'x', label: 'b' }]), /unique/);
    definition = setRequired(definition, 'email', true);
    assert.deepEqual(definition.schema.required, ['firstName', 'email']);
    definition = updateFieldSchema(definition, 'firstName', { maxLength: 50, 'x-cms': { messages: { required: { en: 'Name please' } } } });
    assert.equal(definition.schema.properties!.firstName.maxLength, 50);
    assert.equal(definition.schema.properties!.firstName['x-cms']!.type, 'shortText');
    definition = addField(definition, 'matrix', { name: 'grid' }).definition;
    definition = setMatrix(definition, 'grid', [{ value: 'a', label: 'A' }], [{ value: '1', label: 'One' }, { value: '2', label: 'Two' }]);
    assert.deepEqual(Object.keys(definition.schema.properties!.grid.properties!), ['a']);
    definition = changeFieldType(definition, 'plan', 'checkboxes');
    assert.equal(definition.schema.properties!.plan.type, 'array');
    assert.deepEqual(getOptions(definition, 'plan').map((option) => option.value), ['x']);
    assert.deepEqual(validateDefinition(definition).errors, []);
  });

  it('builds conditions the engine and the editor read back', () => {
    const cases: Array<[Parameters<typeof condition>, Record<string, unknown>, boolean]> = [
      [['plan', 'equals', 'a'], { plan: 'a' }, true],
      [['plan', 'notEquals', 'a'], { plan: 'b' }, true],
      [['plan', 'in', ['a', 'b']], { plan: 'c' }, false],
      [['tags', 'contains', 'x'], { tags: ['x'] }, true],
      [['tags', 'contains', 'x'], {}, false],
      [['qty', 'greaterThan', 5], { qty: 6 }, true],
      [['qty', 'lessThan', 5], {}, false],
      [['name', 'answered'], { name: 'A' }, true],
      [['name', 'answered'], {}, false],
      [['name', 'notAnswered'], {}, true],
      [['name', 'notAnswered'], { name: '' }, true],
      [['name', 'notAnswered'], { name: 'A' }, false],
      [['ok', 'isTrue'], { ok: true }, true],
      [['ok', 'isFalse'], {}, true],
    ];
    for (const [args, data, expected] of cases) {
      const built = condition(...args);
      assert.equal(evaluateCondition(built, data), expected, `${args.join(' ')} ${JSON.stringify(data)}`);
      const described = describeCondition(built);
      assert.equal(described?.operator, args[1]);
      assert.equal(described?.field, args[0]);
    }
  });

  it('sets skip logic on steps', () => {
    let definition = addStep(sample(), { id: 'two' }).definition;
    definition = addStep(definition, { id: 'three' }).definition;
    const first = (definition.uischema as { elements: Array<{ 'x-cms': { id: string } }> }).elements[0]['x-cms'].id;
    definition = setStepNext(definition, 0, [{ when: condition('plan', 'equals', 'a'), goto: 'three' }]);
    assert.ok(validateDefinition(definition).ok);
    const backwards = setStepNext(definition, 2, [{ when: condition('plan', 'equals', 'a'), goto: first }]);
    assert.match(validateDefinition(backwards).errors[0].message, /only go forward/);
  });
});
