/**
 * The builder screen's plain-data helpers: the palette search, the Logic
 * tab's overview, the canvas marks (errors, missing translations) and the
 * server's refused-save errors mapped to fields.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addField, addStep, condition, createDefinition, setRequiredWhen, setRule, setStepNext, updateFieldSchema, type FormDefinition } from '@cms/forms';

import { BACKUP_MAX_AGE_MS, backupDiffers, backupKey, clearBackup, readBackup, writeBackup } from './backup.ts';
import { logicEntries } from './logic.ts';
import { computeMarks, markKey, serverErrorPointers } from './marks.ts';
import { filterPalette, PALETTE } from './palette.ts';
import { checkPattern, PATTERN_PRESETS, presetOf, testPattern } from './pattern.ts';
import { classifySaveFailure, retryDelay } from './save.ts';
import { formatScheduleTime, headerSchedule, pendingSchedules, readScheduleLists, scheduleProblem } from './schedule.ts';

function sample(): FormDefinition {
  let definition = createDefinition({ locales: ['en', 'fr'] });
  definition = addField(definition, 'yesNo', { name: 'callback', label: { en: 'Callback?', fr: 'Rappel ?' } }).definition;
  const phone = addField(definition, 'phone', { name: 'phone', label: { en: 'Phone' } });
  definition = setRule(phone.definition, phone.elementPath!, { effect: 'SHOW', condition: condition('callback', 'isTrue') });
  definition = setRequiredWhen(definition, phone.elementPath!, condition('callback', 'isTrue'));
  const total = addField(definition, 'calculated', { name: 'total', label: { en: 'Total', fr: 'Total' } });
  definition = updateFieldSchema(total.definition, total.path, { 'x-cms': { formula: '1 + 1' } });
  return definition;
}

describe('palette search', () => {
  it('keeps everything without a query', () => {
    assert.equal(filterPalette('  '), PALETTE);
  });

  it('matches type names in English and French, accents and case ignored, and ids', () => {
    const types = (query: string) => filterPalette(query).flatMap((group) => group.types);
    assert.deepEqual(types('mail'), ['email']);
    assert.deepEqual(types('TELEPHONE'), ['phone']);
    assert.ok(types('multiSelect').includes('multiSelect'));
    assert.deepEqual(types('zzz'), []);
  });

  it('a matching group name keeps the whole group', () => {
    const groups = filterPalette('date and time');
    assert.ok(groups.some((group) => group.id === 'dates' && group.types.length === PALETTE.find((item) => item.id === 'dates')!.types.length));
  });
});

describe('logic overview', () => {
  it('lists rules, required-when, skip logic and formulas with their field', () => {
    const entries = logicEntries(sample());
    assert.deepEqual(
      entries.map((entry) => [entry.kind, entry.fieldPath, entry.effect]),
      [
        ['rule', 'phone', 'SHOW'],
        ['requiredWhen', 'phone', undefined],
        ['formula', 'total', undefined],
      ],
    );
    assert.equal(entries[2].formula, '1 + 1');
  });

  it('finds skip logic on steps', () => {
    let definition = sample();
    definition = addStep(definition, { label: { en: 'Two' } }).definition;
    definition = setStepNext(definition, 0, [{ when: condition('callback', 'isTrue'), goto: 'submit' }]);
    const skip = logicEntries(definition).find((entry) => entry.kind === 'skip');
    assert.deepEqual(skip && { path: skip.elementPath, jumps: skip.jumps }, { path: [0], jumps: 1 });
  });
});

describe('canvas marks', () => {
  it('counts errors per row once per pointer, and missing translations in the editing language', () => {
    const definition = sample();
    const marks = computeMarks(definition, ['/schema/properties/phone/title', '/schema/properties/phone/title', '/schema/properties/total'], 'fr');
    assert.equal(marks.errors.get('f:phone'), 1);
    assert.equal(marks.errors.get('f:total'), 1);
    assert.equal(marks.untranslated.get('f:phone'), 1);
    assert.equal(marks.untranslated.get('f:callback'), undefined);
    assert.ok((marks.missingByLocale.fr ?? 0) >= 1);
    assert.equal(computeMarks(definition, [], 'en').untranslated.size, 0);
  });

  it('keys rows like the canvas', () => {
    assert.equal(markKey({ kind: 'field', path: 'a.b' }), 'f:a.b');
    assert.equal(markKey({ kind: 'element', path: [1, 'detail', 0] }), 'e:1/detail/0');
    assert.equal(markKey(null), '');
  });

  it('maps a refused save to pointers', () => {
    assert.deepEqual(
      serverErrorPointers({ errors: [{ path: ['definition', 'schema', 'properties', 'phone', 'pattern'] }, { path: ['name'] }, { path: ['definition', 'uischema', 'elements', 0] }] }),
      ['/schema/properties/phone/pattern', '/uischema/elements/0'],
    );
    assert.deepEqual(serverErrorPointers(undefined), []);
    assert.deepEqual(serverErrorPointers({ errors: 'nope' }), []);
    assert.deepEqual(serverErrorPointers({ errors: [null, 3, { path: 'x' }] }), []);
  });
});

describe('pattern editor', () => {
  it('every preset is valid, safe, anchored and accepts its example', () => {
    for (const preset of PATTERN_PRESETS) {
      assert.deepEqual(checkPattern(preset.pattern), { ok: true, anchored: true }, preset.id);
      assert.equal(testPattern(preset.pattern, preset.example), true, preset.id);
      assert.equal(presetOf(preset.pattern), preset.id);
    }
    assert.equal(testPattern(PATTERN_PRESETS.find((preset) => preset.id === 'postalCodeFr')!.pattern, '7501'), false);
    assert.equal(presetOf('^x$'), 'custom');
    assert.equal(presetOf(''), '');
  });

  it('points at the character where a pattern breaks', () => {
    const at = (pattern: string) => {
      const check = checkPattern(pattern);
      return check.ok || check.kind !== 'syntax' ? null : check.position;
    };
    assert.equal(at('^[0-9]{5}$'), null);
    assert.equal(at('^ab)c$'), 3);
    assert.equal(at('^(?:ab|c$'), 8);
    assert.equal(at('^a{2,1}$'), 6);
    assert.equal(at('^\\p{Foo}$'), 7);
  });

  it('refuses what the server refuses: ReDoS shapes and overlong patterns; notes anchoring', () => {
    const unsafe = checkPattern('^(a+)+$');
    assert.equal(!unsafe.ok && unsafe.kind, 'unsafe');
    assert.deepEqual(checkPattern('[0-9]{5}'), { ok: true, anchored: false });
    assert.equal(checkPattern('a'.repeat(501)).ok, false);
    assert.equal(testPattern('(', 'x'), null);
  });
});

describe('autosave', () => {
  it('retries what may pass later, stops on what will not', () => {
    assert.equal(classifySaveFailure(409, 'CONFLICT'), 'conflict');
    assert.equal(classifySaveFailure(400, undefined), 'invalid');
    assert.equal(classifySaveFailure(403, undefined), 'forbidden');
    for (const status of [undefined, 408, 429, 500, 502, 503]) assert.equal(classifySaveFailure(status, undefined), 'retry');
    assert.deepEqual([1, 2, 3, 4, 5, 6, 10].map(retryDelay), [2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });
});

describe('draft backup', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value), removeItem: (key: string) => void data.delete(key), data };
  };

  it('keeps the draft and the version it was edited from, until cleared', () => {
    const store = memory();
    const definition = sample();
    writeBackup(7, { definition, baseUpdatedAt: '2026-12-01T00:00:00Z' }, store, 1000);
    const backup = readBackup(7, store, 2000);
    assert.deepEqual(backup, { definition, baseUpdatedAt: '2026-12-01T00:00:00Z', savedAt: 1000 });
    assert.equal(backupDiffers(backup!, definition), false);
    assert.equal(backupDiffers(backup!, createDefinition({ locales: ['en'] })), true);
    clearBackup(7, store);
    assert.equal(readBackup(7, store), null);
  });

  it('drops broken, foreign and old backups', () => {
    const store = memory();
    store.setItem(backupKey(1), '{nope');
    assert.equal(readBackup(1, store), null);
    assert.equal(store.data.size, 0);
    store.setItem(backupKey(2), JSON.stringify({ definition: { schema: 1 }, savedAt: 1 }));
    assert.equal(readBackup(2, store, 2), null);
    writeBackup(3, { definition: sample(), baseUpdatedAt: null }, store, 0);
    assert.equal(readBackup(3, store, BACKUP_MAX_AGE_MS + 1), null);
    // Storage that throws (private mode, quota) never breaks the builder.
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('denied'); } };
    writeBackup(4, { definition: sample(), baseUpdatedAt: null }, broken);
    assert.equal(readBackup(4, broken), null);
  });
});

describe('scheduling', () => {
  const now = new Date('2026-12-11T10:00:00Z');
  const schedule = (id: number, action: 'publish' | 'close' | 'open', publishAt: string, draftChangedSince = false) => ({ id, action, publishAt, createdAt: '2026-12-01T00:00:00Z', createdBy: null, draftChangedSince });

  it('refuses a missing time, the past and more than a year ahead', () => {
    assert.equal(scheduleProblem(null, now), 'missing');
    assert.equal(scheduleProblem(new Date('nope'), now), 'missing');
    assert.equal(scheduleProblem(new Date('2026-12-11T09:59:00Z'), now), 'past');
    assert.equal(scheduleProblem(new Date('2027-12-12T10:00:00Z'), now), 'tooFar');
    assert.equal(scheduleProblem(new Date('2026-12-12T09:00:00Z'), now), null);
  });

  it('header: the soonest pending schedule, a stale scheduled publish, failures; bad shapes ignored', () => {
    const state = headerSchedule({
      schedules: [schedule(2, 'close', '2027-01-10T00:00:00Z'), schedule(1, 'publish', '2026-12-20T08:00:00Z', true), { id: 3, action: 'explode', publishAt: 'x' } as never, null as never],
      failedSchedules: [{ id: 9, action: 'publish', publishAt: '2026-12-01T00:00:00Z', error: 'invalid draft', failedAt: null }],
    });
    assert.equal(state.next?.id, 1);
    assert.equal(state.stale, true);
    assert.equal(state.failed, 1);
    assert.deepEqual([...state.scheduled].sort(), ['close', 'publish']);
    assert.deepEqual(headerSchedule(undefined), { next: null, stale: false, failed: 0, scheduled: new Set() });
    assert.equal(pendingSchedules({ schedules: 'oops' as never }).length, 0);
  });

  it('reads the lists of a schedule answer, whatever comes back', () => {
    const lists = { schedules: [schedule(1, 'publish', '2026-12-20T08:00:00Z')], failedSchedules: [] };
    assert.deepEqual(readScheduleLists({ data: lists }), lists);
    assert.deepEqual(readScheduleLists({ data: { schedules: 'x' } }), { schedules: [], failedSchedules: [] });
    assert.deepEqual(readScheduleLists(null), { schedules: [], failedSchedules: [] });
  });

  it('formats a time in a time zone', () => {
    assert.match(formatScheduleTime('2026-12-20T08:00:00Z', 'en-GB', 'Europe/Paris'), /20 Dec 2026, 09:00/);
    assert.equal(formatScheduleTime('nope', 'en'), 'nope');
  });
});
