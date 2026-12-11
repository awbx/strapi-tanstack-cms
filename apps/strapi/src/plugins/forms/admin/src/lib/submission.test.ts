/** One submission's logic: answers grouped by step and section, answer texts split, points, previous / next. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addElement, addField, addStep, createDefinition } from '@cms/forms';

import { fileSize, groupAnswers, mapPoint, matrixRows, neighbours, pointText, rankingItems, type SummaryRow } from './submission.ts';

const row = (path: string, label = path): SummaryRow => ({ path, label, type: 'shortText', text: path });

describe('groupAnswers', () => {
  it('puts every answer in one untitled group without steps or sections', () => {
    let definition = createDefinition();
    definition = addField(definition, 'shortText', { name: 'name', label: 'Name' }).definition;
    definition = addField(definition, 'email', { name: 'email', label: 'Email' }).definition;
    const groups = groupAnswers([row('name'), row('email')], definition, 'en');
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].rows.map((item) => item.path), ['name', 'email']);
    assert.equal(groups[0].step, '');
    assert.equal(groups[0].section, '');
  });

  it('groups by step and by section, in order, translated', () => {
    let definition = createDefinition({ locales: ['en', 'fr'] });
    definition = addField(definition, 'shortText', { name: 'name', label: 'Name' }).definition;
    const section = addElement(definition, 'section', { text: { en: 'Contact', fr: 'Contact FR' } });
    definition = addField(section.definition, 'email', { name: 'email', label: 'Email', parent: section.elementPath }).definition;
    definition = addStep(definition, { label: { en: 'Two', fr: 'Deux' } }).definition;
    const steps = definition.uischema as unknown as { elements: unknown[] };
    definition = addField(definition, 'number', { name: 'age', label: 'Age', parent: [steps.elements.length - 1] }).definition;

    const groups = groupAnswers([row('name'), row('email'), row('age'), row('gone')], definition, 'fr');
    assert.deepEqual(
      groups.map((group) => [group.section, group.rows.map((item) => item.path)]),
      [
        ['', ['name']],
        ['Contact FR', ['email']],
        ['', ['age']],
        ['', ['gone']],
      ],
    );
    assert.equal(groups[2].step, 'Deux');
    assert.equal(groups[3].key, 'other');
    assert.equal(new Set(groups.map((group) => group.key)).size, groups.length);
  });

  it('keeps every answer in one group when the definition is missing', () => {
    const groups = groupAnswers([row('a'), row('b')], null, 'en');
    assert.deepEqual(groups.map((group) => group.rows.length), [2]);
  });
});

describe('answer texts', () => {
  it('splits a matrix answer into rows', () => {
    assert.deepEqual(matrixRows('Speed: Good; Price: Fair: really'), [
      { row: 'Speed', answer: 'Good' },
      { row: 'Price', answer: 'Fair: really' },
    ]);
    assert.deepEqual(matrixRows(''), []);
  });

  it('splits a ranking answer into its items', () => {
    assert.deepEqual(rankingItems('1. Tea, coffee, 2. Water'), ['Tea, coffee', 'Water']);
    assert.deepEqual(rankingItems(''), []);
  });

  it('reads a map pin', () => {
    assert.deepEqual(mapPoint({ lat: 48.85, lng: 2.35 }), { lat: 48.85, lng: 2.35 });
    assert.equal(mapPoint({ lat: '48' }), null);
    assert.equal(mapPoint({ lat: 120, lng: 0 }), null);
    assert.equal(mapPoint(undefined), null);
  });

  it('writes a point', () => {
    assert.equal(pointText({ lat: 48.8566, lng: 2.3522 }), '48.85660° N, 2.35220° E');
    assert.equal(pointText({ lat: -33.9, lng: -70.1 }), '33.90000° S, 70.10000° W');
  });

  it('writes file sizes', () => {
    assert.equal(fileSize(10), '1 KB');
    assert.equal(fileSize(2048), '2 KB');
    assert.equal(fileSize(3 * 1024 * 1024), '3.0 MB');
  });
});

describe('neighbours', () => {
  it('moves inside a page and across pages', () => {
    assert.deepEqual(neighbours(['a', 'b', 'c'], 'b', 1, 1), { previous: { page: 1, index: 0 }, next: { page: 1, index: 2 } });
    assert.deepEqual(neighbours(['a', 'b'], 'a', 2, 3), { previous: { page: 1, index: -1 }, next: { page: 2, index: 1 } });
    assert.deepEqual(neighbours(['a', 'b'], 'b', 2, 3), { previous: { page: 2, index: 0 }, next: { page: 3, index: 0 } });
    assert.deepEqual(neighbours(['a'], 'a', 1, 1), { previous: null, next: null });
    assert.deepEqual(neighbours(['a'], 'x', 1, 1), { previous: null, next: null });
  });
});
