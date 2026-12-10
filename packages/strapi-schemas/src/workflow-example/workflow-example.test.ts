import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  REQUEST_STATUSES,
  TRANSITIONS,
  allowedTransitions,
  basicsStepSchema,
  canEdit,
  contactStepSchema,
  detailsStepSchema,
  earliestNeededOn,
  findTransition,
  requestCreateBodySchema,
  requestInputSchema,
} from './index.ts';

const DOC = 'abcdefghijklmnopqrstuvwx';
const inDays = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

const paths = (result: { success: boolean; error?: { issues: Array<{ path: PropertyKey[] }> } }) =>
  (result.error?.issues ?? []).map((issue) => issue.path.join('.')).sort();

const complete = {
  kind: 'room' as const,
  title: 'Board meeting',
  neededOn: inDays(3),
  location: DOC,
  contactName: 'Ada',
  contactEmail: 'ada@example.com',
};

describe('state machine', () => {
  it('lets the user submit and resubmit, staff do the rest', () => {
    assert.deepEqual(allowedTransitions('draft', 'user').map((t) => t.to), ['submitted']);
    assert.deepEqual(allowedTransitions('changes_requested', 'user').map((t) => t.to), ['submitted']);
    assert.deepEqual(allowedTransitions('submitted', 'staff').map((t) => t.to), ['in_review']);
    assert.deepEqual(allowedTransitions('in_review', 'staff').map((t) => t.to), ['changes_requested', 'approved', 'rejected']);
    assert.deepEqual(allowedTransitions('submitted', 'user'), []);
    assert.deepEqual(allowedTransitions('draft', 'staff'), []);
  });

  it('approved and rejected are final', () => {
    for (const actor of ['user', 'staff'] as const) {
      assert.deepEqual(allowedTransitions('approved', actor), []);
      assert.deepEqual(allowedTransitions('rejected', actor), []);
    }
  });

  it('needs a note to request changes or reject', () => {
    assert.equal(findTransition('in_review', 'changes_requested', 'staff')?.note, 'required');
    assert.equal(findTransition('in_review', 'rejected', 'staff')?.note, 'required');
    assert.equal(findTransition('in_review', 'approved', 'staff')?.note, 'optional');
    assert.equal(findTransition('draft', 'approved', 'staff'), undefined);
  });

  it('only uses known statuses, and edits only in draft or changes_requested', () => {
    for (const t of TRANSITIONS) {
      assert.ok(REQUEST_STATUSES.includes(t.from) && REQUEST_STATUSES.includes(t.to));
    }
    assert.deepEqual(REQUEST_STATUSES.filter(canEdit), ['draft', 'changes_requested']);
  });
});

describe('step schemas', () => {
  it('basics: kind and a 3–120 character title, at most 5 tags', () => {
    assert.ok(basicsStepSchema.safeParse({ kind: 'room', title: 'Room' }).success);
    assert.deepEqual(paths(basicsStepSchema.safeParse({ kind: 'car', title: 'ab' })), ['kind', 'title']);
    assert.deepEqual(paths(basicsStepSchema.safeParse({ kind: 'room', title: 'Room', tags: Array(6).fill(DOC) })), ['tags']);
  });

  it('details: today or later, items of 1–50, document ids', () => {
    assert.ok(detailsStepSchema.safeParse({ neededOn: earliestNeededOn() }).success);
    assert.deepEqual(paths(detailsStepSchema.safeParse({ neededOn: '2001-01-01' })), ['neededOn']);
    assert.deepEqual(paths(detailsStepSchema.safeParse({ neededOn: 'soon' })), ['neededOn']);
    assert.deepEqual(
      paths(detailsStepSchema.safeParse({ neededOn: inDays(1), items: [{ equipment: DOC, quantity: 0 }, { equipment: 'x', quantity: 51 }] })),
      ['items.0.quantity', 'items.1.equipment', 'items.1.quantity'],
    );
  });

  it('contact: email, E.164 phone (empty clears it), watcher emails', () => {
    const base = { contactName: 'Ada', contactEmail: 'ada@example.com' };
    assert.ok(contactStepSchema.safeParse({ ...base, contactPhone: '+212612345678' }).success);
    assert.ok(contactStepSchema.safeParse({ ...base, contactPhone: '' }).success);
    assert.deepEqual(paths(contactStepSchema.safeParse({ ...base, contactPhone: '0612', watchers: ['nope'] })), ['contactPhone', 'watchers.0']);
  });

  it('refuses unknown keys', () => {
    assert.deepEqual(paths(requestCreateBodySchema.safeParse({ data: { kind: 'room', status: 'approved' } })), ['data']);
  });
});

describe('whole request (submit)', () => {
  it('accepts a complete room request', () => {
    assert.ok(requestInputSchema.safeParse(complete).success);
  });

  it('rooms and events need a location, equipment requests an item, reported with the other errors', () => {
    assert.deepEqual(paths(requestInputSchema.safeParse({ ...complete, location: undefined, title: 'x' })), ['location', 'title']);
    // An empty date is one problem, and does not hide the location one.
    assert.deepEqual(paths(requestInputSchema.safeParse({ ...complete, location: undefined, neededOn: '' })), ['location', 'neededOn']);
    assert.deepEqual(paths(requestInputSchema.safeParse({ ...complete, kind: 'event', location: null })), ['location']);
    assert.deepEqual(paths(requestInputSchema.safeParse({ ...complete, kind: 'equipment', location: undefined })), ['items']);
    assert.ok(requestInputSchema.safeParse({ ...complete, kind: 'equipment', items: [{ equipment: DOC, quantity: 2 }] }).success);
  });
});
