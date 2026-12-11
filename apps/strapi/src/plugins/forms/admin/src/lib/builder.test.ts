/**
 * The builder's state and commands (no React): palette, undo/redo with
 * coalescing, drag-and-drop targets, keyboard moves, removal with
 * references, duplication, the logic editors, the JSON tab and the diff.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addField, addStep, condition, createDefinition, DATA_FIELD_TYPES, findReferences, listFields, setRule, STRUCTURE_TYPES, stepsOf, validateDefinition, type FormDefinition } from '@cms/forms';

import { diffDefinitions } from './diff.ts';
import { canRedo, canUndo, initialState, isDirty, reducer, type BuilderState } from './history.ts';
import { isTextPointer, parseDefinition, pointerTarget, toText } from './json.ts';
import { checkFormula, fromModel, operatorsFor, toModel } from './logic.ts';
import { labelFor, PALETTE } from './palette.ts';
import { addFromPalette, defaultTarget, dropTarget, duplicateField, flatten, moveBy, moveRow, removeSelection } from './tree.ts';

const base = () => createDefinition({ locales: ['en', 'fr'] });

function sample(): FormDefinition {
  let definition = base();
  definition = addField(definition, 'shortText', { name: 'name', label: { en: 'Name', fr: 'Nom' }, required: true }).definition;
  definition = addField(definition, 'radio', {
    name: 'topic',
    label: { en: 'Topic', fr: 'Sujet' },
    options: [
      { value: 'sales', label: { en: 'Sales', fr: 'Ventes' } },
      { value: 'other', label: { en: 'Other', fr: 'Autre' } },
    ],
  }).definition;
  const comment = addField(definition, 'longText', { name: 'comment', label: { en: 'Comment', fr: 'Commentaire' } });
  return setRule(comment.definition, comment.elementPath!, { effect: 'SHOW', condition: condition('topic', 'equals', 'other') });
}

const apply = (state: BuilderState, change: Parameters<typeof reducer>[1] extends infer A ? (A extends { type: 'apply'; change: infer C } ? C : never) : never, extra: { coalesce?: string; at?: number } = {}) =>
  reducer(state, { type: 'apply', change, ...extra });

describe('palette', () => {
  it('offers every field type and structure element, once', () => {
    const types = PALETTE.flatMap((group) => group.types);
    assert.equal(new Set(types).size, types.length);
    for (const type of [...DATA_FIELD_TYPES, ...STRUCTURE_TYPES]) assert.ok(types.includes(type), type);
  });

  it('adds each one to an empty form with labels in every locale, and the result is a valid definition', () => {
    for (const type of PALETTE.flatMap((group) => group.types)) {
      const { definition, select } = addFromPalette(base(), type);
      const report = validateDefinition(definition);
      assert.deepEqual(report.errors, [], `${type}: ${JSON.stringify(report.errors)}`);
      assert.ok(select, type);
    }
    assert.deepEqual(labelFor('email', ['en', 'fr', 'de']), { en: 'Email', fr: 'E-mail', de: 'Email' });
  });
});

describe('history', () => {
  it('undoes and redoes helper edits, and a new edit clears the redo list', () => {
    let state = initialState(base());
    state = apply(state, (definition) => addFromPalette(definition, 'email'));
    state = apply(state, (definition) => addFromPalette(definition, 'phone'));
    assert.equal(listFields(state.definition).length, 2);
    assert.equal(state.selection?.kind, 'field');
    state = reducer(state, { type: 'undo' });
    assert.equal(listFields(state.definition).length, 1);
    assert.ok(canRedo(state));
    state = reducer(state, { type: 'redo' });
    assert.equal(listFields(state.definition).length, 2);
    state = reducer(state, { type: 'undo' });
    state = apply(state, (definition) => addFromPalette(definition, 'url'));
    assert.ok(!canRedo(state));
    assert.deepEqual(listFields(state.definition).map((field) => field.type), ['email', 'url']);
  });

  it('typing in one box is one step; another box or a pause starts a new one', () => {
    let state = initialState(sample());
    const rename = (text: string) => (definition: FormDefinition) => ({ ...definition, settings: { submitLabel: text } });
    state = apply(state, rename('S'), { coalesce: 'submit', at: 1000 });
    state = apply(state, rename('Se'), { coalesce: 'submit', at: 1200 });
    state = apply(state, rename('Sen'), { coalesce: 'submit', at: 1400 });
    assert.equal(state.past.length, 1);
    state = apply(state, rename('Send'), { coalesce: 'submit', at: 5000 });
    assert.equal(state.past.length, 2);
    state = reducer(state, { type: 'undo' });
    state = reducer(state, { type: 'undo' });
    assert.equal(state.definition.settings, undefined);
    assert.ok(!canUndo(state));
  });

  it('tracks what is saved; a load starts the history again; stale selections are dropped', () => {
    let state = initialState(sample());
    assert.ok(!isDirty(state));
    state = reducer(state, { type: 'select', selection: { kind: 'field', path: 'comment' } });
    state = apply(state, (definition) => removeSelection(definition, { kind: 'field', path: 'comment' }));
    assert.equal(state.selection, null);
    assert.ok(isDirty(state));
    state = reducer(state, { type: 'saved', revision: state.revision });
    assert.ok(!isDirty(state));
    state = reducer(state, { type: 'load', definition: sample() });
    assert.ok(!canUndo(state));
    assert.ok(!isDirty(state));
    state = reducer(state, { type: 'select', selection: { kind: 'field', path: 'nope' } });
    assert.equal(state.selection, null);
  });

  it('a JSON replacement is undoable like any edit', () => {
    let state = initialState(sample());
    const parsed = parseDefinition(toText(base()));
    assert.ok(parsed.ok);
    state = reducer(state, { type: 'replace', definition: parsed.definition });
    assert.equal(listFields(state.definition).length, 0);
    state = reducer(state, { type: 'undo' });
    assert.equal(listFields(state.definition).length, 3);
  });
});

describe('canvas', () => {
  it('flattens fields, sections, repeaters and steps with end rows', () => {
    let definition = sample();
    definition = addFromPalette(definition, 'section').definition;
    const repeater = addField(definition, 'repeater', { name: 'people', label: 'People' });
    definition = addField(repeater.definition, 'shortText', { name: 'who', label: 'Who', parent: repeater.elementPath }).definition;
    const rows = flatten(definition);
    assert.deepEqual(
      rows.map((row) => `${row.kind}:${row.fieldPath ?? row.type}@${row.depth}`),
      ['control:name@0', 'control:topic@0', 'control:comment@0', 'section:section@0', 'end:section@1', 'repeater:people@0', 'control:people.who@1', 'end:repeater@1', 'end:section@0'],
    );
  });

  it('drops before a row going up, after it going down, at the end of a container, first in a step', () => {
    let definition = sample();
    definition = addFromPalette(definition, 'section').definition;
    let rows = flatten(definition);
    const name = rows.find((row) => row.fieldPath === 'name')!;
    const comment = rows.find((row) => row.fieldPath === 'comment')!;
    const sectionEnd = rows.find((row) => row.kind === 'end' && row.path.length === 1)!;

    const down = dropTarget(rows, name, comment.id)!;
    definition = moveRow(definition, name, down).definition;
    assert.deepEqual(listFields(definition).map((field) => field.path), ['topic', 'comment', 'name']);

    rows = flatten(definition);
    const movedName = rows.find((row) => row.fieldPath === 'name')!;
    const topic = rows.find((row) => row.fieldPath === 'topic')!;
    definition = moveRow(definition, movedName, dropTarget(rows, movedName, topic.id)!).definition;
    assert.deepEqual(listFields(definition).map((field) => field.path), ['name', 'topic', 'comment']);

    rows = flatten(definition);
    const inSection = moveRow(definition, rows.find((row) => row.fieldPath === 'topic')!, dropTarget(rows, rows.find((row) => row.fieldPath === 'topic')!, sectionEnd.id)!);
    assert.equal(inSection.select?.kind, 'field');
    const topicField = listFields(inSection.definition).find((field) => field.path === 'topic')!;
    assert.equal(topicField.elementPath!.length, 2, 'inside the section');

    // Palette drops.
    const target = dropTarget(flatten(definition), 'email', sectionEnd.id)!;
    const added = addFromPalette(definition, 'email', target);
    assert.equal(listFields(added.definition).find((field) => field.type === 'email')!.elementPath!.length, 2);

    // Steps: fields go first into a step dropped on; steps only among steps.
    let steps = addStep(sample(), { label: 'Two' }).definition;
    const stepRows = flatten(steps);
    const stepTwo = stepRows.filter((row) => row.kind === 'step')[1];
    assert.deepEqual(dropTarget(stepRows, 'email', stepTwo.id), { parent: stepTwo.path, index: 0 });
    assert.equal(dropTarget(stepRows, 'step', stepRows.find((row) => row.fieldPath === 'name')!.id), null);
    const stepOne = stepRows.filter((row) => row.kind === 'step')[0];
    steps = moveRow(steps, stepOne, dropTarget(stepRows, stepOne, stepTwo.id)!).definition;
    assert.equal(stepsOf(steps.uischema)[0].label, 'Two');
  });

  it('moves with the keyboard (up/down among siblings), refusing to leave the list', () => {
    const definition = sample();
    const down = moveBy(definition, [0], 1)!;
    assert.deepEqual(listFields(down.definition).map((field) => field.path), ['topic', 'name', 'comment']);
    assert.deepEqual(down.select, { kind: 'field', path: 'name' });
    assert.equal(moveBy(definition, [0], -1), null);
    assert.equal(moveBy(definition, [2], 1), null);
  });

  it('adds after the selection, or inside a selected container', () => {
    const definition = addFromPalette(sample(), 'section').definition;
    assert.deepEqual(defaultTarget(definition, { kind: 'field', path: 'name' }), { parent: [], index: 1 });
    assert.deepEqual(defaultTarget(definition, { kind: 'element', path: [3] }), { parent: [3], index: 0 });
    assert.equal(defaultTarget(definition, null), undefined);
  });

  it('removes a field with the rules that test it; duplicates a field after itself', () => {
    const definition = sample();
    assert.equal(findReferences(definition, 'topic').length, 1);
    const removed = removeSelection(definition, { kind: 'field', path: 'topic' }).definition;
    assert.equal(listFields(removed).find((field) => field.path === 'comment')!.control!.rule, undefined);
    const copy = duplicateField(definition, 'comment');
    assert.deepEqual(copy.select, { kind: 'field', path: 'comment2' });
    const fields = listFields(copy.definition);
    assert.deepEqual(fields.map((field) => field.path), ['name', 'topic', 'comment', 'comment2']);
    assert.deepEqual(fields[3].control!.rule, fields[2].control!.rule);
    assert.deepEqual(validateDefinition(copy.definition).errors, []);
  });
});

describe('logic', () => {
  it('reads conditions into rows and compiles them back with the helpers', () => {
    const single = condition('topic', 'equals', 'other');
    assert.deepEqual(toModel(single), { join: 'all', rows: [{ field: 'topic', operator: 'equals', value: 'other' }] });
    const compiled = fromModel({ join: 'any', rows: [{ field: 'topic', operator: 'equals', value: 'other' }, { field: 'age', operator: 'greaterThan', value: '17' }] }, { age: 'number' });
    assert.deepEqual(compiled, { type: 'OR', conditions: [condition('topic', 'equals', 'other'), condition('age', 'greaterThan', 17)] });
    assert.deepEqual(toModel(compiled), { join: 'any', rows: [{ field: 'topic', operator: 'equals', value: 'other' }, { field: 'age', operator: 'greaterThan', value: 17 }] });
    assert.equal(fromModel({ join: 'all', rows: [{ field: 'topic', operator: 'equals', value: '' }] }), undefined, 'incomplete rows are left out');
    assert.equal(toModel({ scope: '#/properties/x', schema: { minLength: 3 } }), null, 'custom conditions stay in the JSON');
    assert.ok(operatorsFor('checkboxes').includes('contains'));
    assert.ok(!operatorsFor('yesNo').includes('equals'));
  });

  it('checks formulas with the server parser and the form fields', () => {
    let definition = sample();
    definition = addField(definition, 'number', { name: 'qty', label: 'Qty' }).definition;
    assert.equal(checkFormula(definition, 'qty * 2').ok, true);
    const unknown = checkFormula(definition, 'qty * price');
    assert.deepEqual(unknown.unknown, ['price']);
    assert.ok(checkFormula(definition, 'qty * (').error);
    assert.equal(checkFormula(definition, 'total + 1', 'total').error, 'self');
  });
});

describe('JSON tab', () => {
  it('parses text into a definition or a readable error', () => {
    assert.equal(parseDefinition('{').ok, false);
    assert.equal(parseDefinition('[]').ok, false);
    assert.equal(parseDefinition('{"schema":{},"uischema":{}}').ok, false);
    const parsed = parseDefinition(toText(sample()));
    assert.ok(parsed.ok && listFields(parsed.definition).length === 3);
  });

  it('maps JSON pointers of the definition check to fields and elements', () => {
    const repeater = addField(sample(), 'repeater', { name: 'people', label: 'People' });
    const definition = addField(repeater.definition, 'email', { name: 'mail', label: 'Mail', parent: repeater.elementPath }).definition;
    assert.deepEqual(pointerTarget(definition, '/schema/properties/name/maxLength'), { kind: 'field', path: 'name' });
    assert.deepEqual(pointerTarget(definition, '/schema/properties/people/items/properties/mail/format'), { kind: 'field', path: 'people.mail' });
    assert.deepEqual(pointerTarget(definition, '/uischema/elements/2/rule'), { kind: 'element', path: [2] });
    assert.deepEqual(pointerTarget(definition, '/uischema/elements/3/options/detail/elements/0'), { kind: 'element', path: [3, 'detail', 0] });
    assert.equal(pointerTarget(definition, '/uischema/elements/99'), null);
    assert.equal(pointerTarget(definition, '/locales'), null);
    assert.ok(isTextPointer(definition, '/schema/properties/name/title'));
    assert.ok(!isTextPointer(definition, '/schema/properties/name/maxLength'));
  });
});

describe('publish diff', () => {
  it('lists added, removed, relabelled, required and logic changes', () => {
    const before = sample();
    let after = removeSelection(before, { kind: 'field', path: 'comment' }).definition;
    after = addField(after, 'email', { name: 'email', label: 'Email', required: true }).definition;
    after = JSON.parse(JSON.stringify(after).replace('"Name"', '"Your name"'));
    const diff = diffDefinitions(before, after);
    const kinds = diff.fields.map((change) => `${change.kind}:${change.path}`).sort();
    assert.deepEqual(kinds, ['added:email', 'label:name', 'removed:comment']);
    assert.equal(diffDefinitions(before, before).same, true);
    assert.equal(diffDefinitions(null, before).fields.length, 3);
    const steps = diffDefinitions(before, addStep(before, { label: 'Two' }).definition);
    assert.deepEqual(steps.steps, { from: 0, to: 2 });
  });
});
