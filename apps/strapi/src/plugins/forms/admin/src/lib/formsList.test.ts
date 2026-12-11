/** The forms list: slug, search, filters from the query string, sort and pages. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { filterForms, paginate, readFilters, slugify, SLUG_PATTERN, sortForms, type ListForm } from './formsList.ts';

const form = (id: number, patch: Partial<ListForm>): ListForm => ({
  id,
  name: `Form ${id}`,
  slug: `form-${id}`,
  title: null,
  formStatus: 'draft',
  access: 'public',
  submissionCount: 0,
  lastSubmissionAt: null,
  opensAt: null,
  closesAt: null,
  updatedAt: `2026-01-0${id}T00:00:00.000Z`,
  ...patch,
});

const forms = [
  form(1, { name: 'Contact', slug: 'contact', title: { en: 'Contact us', fr: 'Contactez-nous' }, formStatus: 'published', submissionCount: 12, lastSubmissionAt: '2026-02-01T00:00:00.000Z' }),
  form(2, { name: 'Volunteer sign-up', access: 'unlisted', submissionCount: 3 }),
  form(3, { name: 'Event feedback', formStatus: 'closed', access: 'signed-in', submissionCount: 40, lastSubmissionAt: '2026-01-20T00:00:00.000Z' }),
];

describe('forms list', () => {
  it('slugifies names like the server expects', () => {
    assert.equal(slugify('  Zoë’s Volunteer Sign-up! 2026 '), 'zoe-s-volunteer-sign-up-2026');
    assert.equal(slugify('***'), '');
    assert.ok(SLUG_PATTERN.test(slugify('Été 2026 — Inscriptions')));
    assert.equal(slugify('a'.repeat(150)).length, 100);
  });

  it('reads status and access filters from the query string, ignoring the rest', () => {
    const parsed = readFilters({ $and: [{ formStatus: { $eq: 'draft' } }, { access: { $ne: 'public' } }, { name: { $eq: 'x' } }, { access: { $contains: 'p' } }] });
    assert.deepEqual(parsed, [
      { name: 'formStatus', operator: '$eq', value: 'draft' },
      { name: 'access', operator: '$ne', value: 'public' },
    ]);
    // qs turns arrays of more than 20 items into objects: read those too.
    assert.deepEqual(readFilters({ $and: { 0: { access: { $eq: 'unlisted' } } } }), [{ name: 'access', operator: '$eq', value: 'unlisted' }]);
    assert.deepEqual(readFilters(undefined), []);
    assert.deepEqual(readFilters('nonsense'), []);
  });

  it('searches name, slug and titles in every locale, and applies the filters', () => {
    assert.deepEqual(filterForms(forms, { q: 'contactez' }).map((f) => f.id), [1]);
    assert.deepEqual(filterForms(forms, { q: 'form-2' }).map((f) => f.id), [2]);
    assert.deepEqual(filterForms(forms, { q: 'event FEED' }).map((f) => f.id), [3]);
    assert.deepEqual(filterForms(forms, { filters: [{ name: 'access', operator: '$ne', value: 'public' }] }).map((f) => f.id), [2, 3]);
    assert.deepEqual(filterForms(forms, { q: 'e', filters: [{ name: 'formStatus', operator: '$eq', value: 'closed' }] }).map((f) => f.id), [3]);
  });

  it('sorts on a column, empty values last, the latest change first by default', () => {
    assert.deepEqual(sortForms(forms, null).map((f) => f.id), [3, 2, 1]);
    assert.deepEqual(sortForms(forms, 'submissionCount:ASC').map((f) => f.id), [2, 1, 3]);
    assert.deepEqual(sortForms(forms, 'submissionCount:DESC').map((f) => f.id), [3, 1, 2]);
    assert.deepEqual(sortForms(forms, 'lastSubmissionAt:DESC').map((f) => f.id), [1, 3, 2]);
    assert.deepEqual(sortForms(forms, 'lastSubmissionAt:ASC').map((f) => f.id), [3, 1, 2]);
    assert.deepEqual(sortForms(forms, 'name:ASC', (f) => (f.id === 1 ? 'Zebra' : f.name)).map((f) => f.id), [3, 2, 1]);
    assert.deepEqual(sortForms(forms, 'nope:ASC').map((f) => f.id), [3, 2, 1]);
  });

  it('cuts pages, clamping the page and the size', () => {
    const items = Array.from({ length: 25 }, (_, i) => i);
    assert.deepEqual(paginate(items, '2', '10'), { rows: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19], pagination: { page: 2, pageSize: 10, pageCount: 3, total: 25 } });
    assert.deepEqual(paginate(items, '9', '10').pagination.page, 3);
    assert.deepEqual(paginate(items, 'x', undefined).rows.length, 10);
    assert.deepEqual(paginate([], 1, 10), { rows: [], pagination: { page: 1, pageSize: 10, pageCount: 0, total: 0 } });
  });
});
