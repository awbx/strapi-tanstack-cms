/**
 * Scheduled publishing of the form builder (plugin forms, SPEC.md §12
 * "Schedules"): `POST/DELETE /forms/forms/:id/schedule`, the schedules in
 * `GET /forms/forms(/:id)`, the every-minute job (called here with a fake
 * `now`), replicas racing for the same schedule, retries, the audit log,
 * RBAC and per-form roles, and the publish-schedule homepage widget.
 *
 * SQLite by default; TEST_DATABASE_URL=postgres://… runs it on Postgres.
 */
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { addField, createDefinition } from '@cms/forms';

import { client, startStrapi } from './harness.ts';

const FORM = 'plugin::forms.form';
const SCHEDULE = 'plugin::forms.form-schedule';
const LOG = 'plugin::audit-log.log';
const HOUR = 3_600_000;
const MINUTE = 60_000;
const DAY = 24 * HOUR;

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let strapi: any;
let superToken: string;

const admin = (method: string, url: string, body?: unknown, token = superToken) => api.request(method, url, { body, token });

async function publicGet(url: string) {
  const res = await fetch(`${app.url}${url}`);
  return { status: res.status, body: (await res.json().catch(() => null)) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function adminWith(email: string, actions: string[]) {
  const role = await strapi.service('admin::role').create({ name: email, description: email });
  await strapi.service('admin::role').assignPermissions(
    role.id,
    actions.map((action) => ({ action, subject: null, properties: {}, conditions: [] })),
  );
  const user = await strapi.service('admin::user').create({ email, firstname: 'Ed', lastname: 'Itor', password: 'Editor-password-1', isActive: true, roles: [role.id] });
  const login = await api.post('/admin/login', { email, password: 'Editor-password-1' });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  return { token: login.body.data.token as string, id: user.id as number, roleId: role.id as number };
}

async function logged(where: Record<string, unknown>) {
  await strapi.plugin('audit-log').service('recorder').flush();
  return strapi.db.query(LOG).findMany({ where, orderBy: [{ id: 'asc' }] });
}

function definitionWith(...names: string[]) {
  let definition = createDefinition({ locales: ['en'] });
  for (const name of names) definition = addField(definition, 'shortText', { name, label: { en: name } }).definition;
  return definition;
}

let seq = 0;
async function createForm({ publish = true, settings = {} as Record<string, unknown>, token = superToken } = {}) {
  seq += 1;
  const created = await admin('POST', '/forms/forms', { name: `Scheduled ${seq}`, slug: `scheduled-${seq}`, definition: definitionWith('name'), ...settings }, token);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  if (!publish) return created.body.data;
  const published = await admin('POST', `/forms/forms/${created.body.data.id}/publish`, undefined, token);
  assert.equal(published.status, 200, JSON.stringify(published.body));
  return published.body.data;
}

const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const schedules = () => strapi.plugin('forms').service('schedules');
/** The job as one replica runs it, at a fake `now`. */
const runAt = (ms: number, runner = 'test-runner') => schedules().runDue(new Date(Date.now() + ms), runner);
const fieldsOf = (body: { data: { form: { schema: { properties: Record<string, unknown> } } } }) => Object.keys(body.data.form.schema.properties).sort();

before(async () => {
  app = await startStrapi({
    env: {
      CRON_ENABLED: 'false',
      ...(process.env.TEST_DATABASE_URL && { DATABASE_CLIENT: 'postgres', DATABASE_URL: process.env.TEST_DATABASE_URL }),
    },
  });
  strapi = app.strapi;
  api = client(app.url);
  const register = await api.post('/admin/register-admin', { email: 'admin@example.com', firstname: 'Ada', lastname: 'Admin', password: 'Admin-password-1' });
  assert.equal(register.status, 200, JSON.stringify(register.body));
  superToken = register.body.data.token;
});

after(async () => {
  await app?.stop();
});

// Each test sees only its own schedules (the job runs whatever is due).
beforeEach(async () => {
  await strapi.db.query(SCHEDULE).deleteMany({ where: {} });
});

describe('scheduled publish', () => {
  it('publishes the reviewed draft at its time: a new version the site serves, audited as system', async () => {
    const form = await createForm();
    assert.equal((await admin('PUT', `/forms/forms/${form.id}`, { definition: definitionWith('name', 'phone') })).status, 200);
    const publishAt = at(HOUR);
    const scheduled = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt });
    assert.equal(scheduled.status, 200, JSON.stringify(scheduled.body));
    const [item] = scheduled.body.data.schedules;
    assert.equal(scheduled.body.data.schedules.length, 1);
    assert.equal(typeof item.id, 'string');
    assert.equal(item.action, 'publish');
    assert.equal(item.publishAt, publishAt);
    assert.equal(item.draftChangedSince, false);
    assert.equal(item.createdBy.name, 'Ada Admin (admin@example.com)');
    assert.ok(item.createdBy.id > 0);
    assert.ok(Date.parse(item.createdAt) <= Date.now());
    assert.deepEqual(scheduled.body.data.failedSchedules, []);

    // Listed with the form and in the forms list.
    const got = await admin('GET', `/forms/forms/${form.id}`);
    assert.deepEqual(got.body.data.schedules, scheduled.body.data.schedules);
    assert.deepEqual(got.body.data.failedSchedules, []);
    const list = await admin('GET', '/forms/forms');
    const row = list.body.data.find((entry: { id: number }) => entry.id === form.id);
    assert.deepEqual(row.nextSchedule, { action: 'publish', publishAt });
    assert.ok(list.body.data.filter((entry: { id: number }) => entry.id !== form.id).every((entry: { nextSchedule: unknown }) => entry.nextSchedule === null));

    // Not yet due: nothing happens.
    assert.deepEqual(await runAt(30 * MINUTE), []);
    assert.deepEqual(fieldsOf((await publicGet(`/api/forms/${form.slug}`)).body), ['name']);

    const results = await runAt(HOUR + MINUTE);
    assert.deepEqual(results.map((result: { outcome: string }) => result.outcome), ['done']);
    const live = await publicGet(`/api/forms/${form.slug}`);
    assert.equal(live.status, 200);
    assert.equal(live.body.data.version, 2);
    assert.deepEqual(fieldsOf(live.body), ['name', 'phone']);

    const after = await admin('GET', `/forms/forms/${form.id}`);
    assert.equal(after.body.data.version, 2);
    assert.equal(after.body.data.hasChanges, false);
    assert.deepEqual(after.body.data.schedules, []);
    const versions = await admin('GET', `/forms/forms/${form.id}/versions`);
    assert.match(versions.body.data[0].publishedBy, /^system \(scheduled by Ada Admin \(admin@example\.com\)\)$/);

    const audit = await logged({ action: 'publish', contentType: FORM, entryRef: String(form.id), actorType: 'system' });
    assert.equal(audit.length, 1);
    assert.match(audit[0].label, /version 2, scheduled by Ada Admin/);
    const asked = await logged({ action: 'update', contentType: FORM, entryRef: String(form.id), actorType: 'admin' });
    assert.ok(asked.some((entry: { label: string; changedFields: string[] }) => entry.changedFields?.includes('schedule') && entry.label.includes(`publish scheduled for ${publishAt}`)));

    // Ran once: running the job again changes nothing.
    assert.deepEqual(await runAt(2 * HOUR), []);
  });

  it('publishes the snapshot, and says when the draft changed since', async () => {
    const form = await createForm({ publish: false });
    const scheduled = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR), action: 'publish' });
    assert.equal(scheduled.status, 200, JSON.stringify(scheduled.body));
    assert.equal(scheduled.body.data.schedules[0].draftChangedSince, false);

    await admin('PUT', `/forms/forms/${form.id}`, { definition: definitionWith('name', 'later') });
    const changed = await admin('GET', `/forms/forms/${form.id}`);
    assert.equal(changed.body.data.schedules[0].draftChangedSince, true);
    // Back to what was reviewed (keys in another order): unchanged again.
    await admin('PUT', `/forms/forms/${form.id}`, { definition: JSON.parse(JSON.stringify(definitionWith('name'))) });
    assert.equal((await admin('GET', `/forms/forms/${form.id}`)).body.data.schedules[0].draftChangedSince, false);
    await admin('PUT', `/forms/forms/${form.id}`, { definition: definitionWith('name', 'later') });

    assert.equal((await publicGet(`/api/forms/${form.slug}`)).status, 404, 'a draft until its time');
    await runAt(HOUR + MINUTE);
    const live = await publicGet(`/api/forms/${form.slug}`);
    assert.equal(live.status, 200);
    assert.deepEqual(fieldsOf(live.body), ['name'], 'the snapshot, not the later draft');
    const after = await admin('GET', `/forms/forms/${form.id}`);
    assert.equal(after.body.data.formStatus, 'published');
    assert.equal(after.body.data.version, 1);
    assert.equal(after.body.data.hasChanges, true, 'the draft still differs from what is live');
  });

  it('replaces a pending publish; cancels; close and open schedules add up', async () => {
    const form = await createForm();
    await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) });
    const close = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(3 * HOUR), action: 'close' });
    assert.equal(close.status, 200);
    const later = at(2 * HOUR);
    const replaced = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: later });
    assert.deepEqual(replaced.body.data.schedules.map((item: { action: string }) => item.action), ['publish', 'close']);
    assert.equal(replaced.body.data.schedules[0].publishAt, later, 'one pending publish: the new time');
    const open = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(4 * HOUR), action: 'open' });
    assert.deepEqual(open.body.data.schedules.map((item: { action: string }) => item.action), ['publish', 'close', 'open']);

    const publishId = open.body.data.schedules[0].id;
    const cancelled = await admin('DELETE', `/forms/forms/${form.id}/schedule/${publishId}`);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.deepEqual(cancelled.body.data.schedules.map((item: { action: string }) => item.action), ['close', 'open']);
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}/schedule/${publishId}`)).status, 404, 'already cancelled');
    const other = await createForm();
    assert.equal((await admin('DELETE', `/forms/forms/${other.id}/schedule/${cancelled.body.data.schedules[0].id}`)).status, 404, 'another form\'s schedule');
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}/schedule/nope`)).status, 404);
    const audit = await logged({ action: 'update', contentType: FORM, entryRef: String(form.id) });
    assert.ok(audit.some((entry: { label: string }) => /scheduled publish for .* cancelled/.test(entry.label)));

    // Deleting the form deletes its schedules.
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}`)).status, 204);
    assert.equal(await strapi.db.query(SCHEDULE).count({ where: { form: { id: form.id } } }), 0);
    assert.equal(await strapi.db.query(SCHEDULE).count({}), 0);
  });

  it('closes and reopens the form at their times', async () => {
    const form = await createForm();
    await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR), action: 'close' });
    await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(2 * HOUR), action: 'open' });

    await runAt(HOUR + MINUTE);
    let got = await admin('GET', `/forms/forms/${form.id}`);
    assert.equal(got.body.data.formStatus, 'closed');
    assert.equal((await publicGet(`/api/forms/${form.slug}`)).body.data.availability, 'closed');
    assert.deepEqual(got.body.data.schedules.map((item: { action: string; draftChangedSince: boolean }) => [item.action, item.draftChangedSince]), [['open', false]]);

    // A closing date already past would keep it closed: reopening lifts it.
    await strapi.db.query(FORM).update({ where: { id: form.id }, data: { closesAt: new Date(Date.now() - DAY) } });
    await runAt(2 * HOUR + MINUTE);
    got = await admin('GET', `/forms/forms/${form.id}`);
    assert.equal(got.body.data.formStatus, 'published');
    assert.equal(got.body.data.closesAt, null);
    assert.equal((await publicGet(`/api/forms/${form.slug}`)).body.data.availability, 'open');

    const audit = await logged({ action: 'update', contentType: FORM, entryRef: String(form.id), actorType: 'system' });
    assert.deepEqual(audit.map((entry: { label: string }) => entry.label.replace(/^.*: /, '')), ['closed, scheduled by Ada Admin (admin@example.com)', 'reopened, scheduled by Ada Admin (admin@example.com)']);
    assert.deepEqual(audit[1].changedFields.sort(), ['closesAt', 'formStatus']);
  });

  it('close and open need a form published by then', async () => {
    const draft = await createForm({ publish: false });
    const refused = await admin('POST', `/forms/forms/${draft.id}/schedule`, { publishAt: at(HOUR), action: 'close' });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.error.details.code, 'NOT_PUBLISHED');
    await admin('POST', `/forms/forms/${draft.id}/schedule`, { publishAt: at(2 * HOUR) });
    assert.equal((await admin('POST', `/forms/forms/${draft.id}/schedule`, { publishAt: at(HOUR), action: 'close' })).status, 400, 'before the publication');
    assert.equal((await admin('POST', `/forms/forms/${draft.id}/schedule`, { publishAt: at(3 * HOUR), action: 'close' })).status, 200, 'after it');
    const results = await runAt(3 * HOUR + MINUTE);
    assert.deepEqual(results.map((result: { action: string; outcome: string }) => `${result.action}:${result.outcome}`), ['publish:done', 'close:done']);
    assert.equal((await admin('GET', `/forms/forms/${draft.id}`)).body.data.formStatus, 'closed');
  });
});

describe('validation', () => {
  it('refuses a draft that does not validate, with the errors of publish', async () => {
    const form = await createForm();
    await strapi.db.query(FORM).update({ where: { id: form.id }, data: { definition: { version: 1, locales: [] } } });
    const publish = await admin('POST', `/forms/forms/${form.id}/publish`);
    const schedule = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) });
    assert.equal(schedule.status, 400);
    assert.equal(schedule.body.error.details.code, 'DEFINITION');
    assert.deepEqual(schedule.body.error, publish.body.error);
    assert.equal(await strapi.db.query(SCHEDULE).count({}), 0);
    // Close and open do not publish the draft: allowed.
    assert.equal((await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR), action: 'close' })).status, 200);
  });

  it('refuses past dates, more than a year ahead, and bad bodies', async () => {
    const form = await createForm();
    const past = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(-MINUTE) });
    assert.equal(past.status, 400);
    assert.equal(past.body.error.details.code, 'PAST');
    assert.deepEqual(past.body.error.details.errors[0].path, ['publishAt']);
    const far = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(366 * DAY) });
    assert.equal(far.body.error.details.code, 'TOO_FAR');
    assert.equal((await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(364 * DAY) })).status, 200);
    for (const body of [{}, { publishAt: 'tomorrow' }, { publishAt: '2030-01-01T10:00:00' }, { publishAt: at(HOUR), action: 'unpublish' }, { publishAt: at(HOUR), extra: 1 }]) {
      const res = await admin('POST', `/forms/forms/${form.id}/schedule`, body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    // Any offset, stored in UTC.
    const offset = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: '2027-06-01T12:00:00+02:00', action: 'close' });
    assert.ok(offset.body.data.schedules.some((item: { publishAt: string }) => item.publishAt === '2027-06-01T10:00:00.000Z'));
  });
});

describe('permissions', () => {
  it('needs forms.manage to schedule and cancel; readers see the schedules', async () => {
    const manager = await adminWith('sched-manager@example.com', ['plugin::forms.forms.manage']);
    const reader = await adminWith('sched-reader@example.com', ['plugin::forms.submissions.read']);
    const nobody = await adminWith('sched-nobody@example.com', []);
    const form = await createForm();

    const byManager = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) }, manager.token);
    assert.equal(byManager.status, 200, JSON.stringify(byManager.body));
    assert.equal(byManager.body.data.schedules[0].createdBy.id, manager.id);
    assert.equal(byManager.body.data.schedules[0].createdBy.name, 'Ed Itor (sched-manager@example.com)');
    const id = byManager.body.data.schedules[0].id;

    assert.equal((await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) }, reader.token)).status, 403);
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}/schedule/${id}`, undefined, reader.token)).status, 403);
    assert.equal((await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) }, nobody.token)).status, 403);
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}/schedule/${id}`, undefined, nobody.token)).status, 403);
    assert.equal((await api.request('POST', `/forms/forms/${form.id}/schedule`, { body: { publishAt: at(HOUR) } })).status, 401);

    const seen = await admin('GET', `/forms/forms/${form.id}`, undefined, reader.token);
    assert.equal(seen.body.data.schedules.length, 1);
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}/schedule/${id}`, undefined, manager.token)).status, 200);
  });

  it('a form restricted to other roles answers 404', async () => {
    const insider = await adminWith('sched-insider@example.com', ['plugin::forms.forms.manage']);
    const outsider = await adminWith('sched-outsider@example.com', ['plugin::forms.forms.manage']);
    const form = await createForm({ settings: { allowedRoles: [insider.roleId] } });
    const mine = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) }, insider.token);
    assert.equal(mine.status, 200);
    assert.equal((await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) }, outsider.token)).status, 404);
    assert.equal((await admin('DELETE', `/forms/forms/${form.id}/schedule/${mine.body.data.schedules[0].id}`, undefined, outsider.token)).status, 404);
    const list = await admin('GET', '/forms/forms', undefined, outsider.token);
    assert.equal(list.body.data.some((entry: { id: number }) => entry.id === form.id), false);
    // Nor in the homepage widget.
    const widget = await admin('GET', '/publish-schedule/upcoming?days=7', undefined, outsider.token);
    assert.equal(widget.status, 200, JSON.stringify(widget.body));
    assert.equal(widget.body.data.upcoming.some((item: { id: string }) => item.id === `form-schedule:${mine.body.data.schedules[0].id}`), false);
    const insiderWidget = await admin('GET', '/publish-schedule/upcoming?days=7', undefined, insider.token);
    assert.ok(insiderWidget.body.data.upcoming.some((item: { id: string }) => item.id === `form-schedule:${mine.body.data.schedules[0].id}`));
  });
});

describe('the job', () => {
  it('publishes once when replicas run it at the same time', async () => {
    const form = await createForm();
    await admin('PUT', `/forms/forms/${form.id}`, { definition: definitionWith('name', 'race') });
    await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) });
    const runs = await Promise.all(['replica-a', 'replica-b', 'replica-c'].map((runner) => runAt(HOUR + MINUTE, runner)));
    assert.equal(runs.flat().length, 1, JSON.stringify(runs));
    assert.equal(runs.flat()[0].outcome, 'done');
    const versions = await admin('GET', `/forms/forms/${form.id}/versions`);
    assert.deepEqual(versions.body.data.map((version: { version: number }) => version.version), [2, 1]);
    assert.equal((await logged({ action: 'publish', contentType: FORM, entryRef: String(form.id), actorType: 'system' })).length, 1);
  });

  it('retries a failed run with backoff, then gives up and shows the error', async () => {
    const form = await createForm();
    const scheduled = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) });
    const id = Number(scheduled.body.data.schedules[0].id);
    const forms = strapi.plugin('forms').service('forms');
    const publish = forms.publish;
    let failures = 0;
    forms.publish = async () => {
      failures += 1;
      throw new Error('storage unavailable');
    };
    try {

      assert.equal((await runAt(HOUR))[0].outcome, 'retry');
      let row = await strapi.db.query(SCHEDULE).findOne({ where: { id } });
      assert.equal(row.attempts, 1);
      assert.equal(row.lastError, 'storage unavailable');
      assert.equal(new Date(row.runAt).getTime() - new Date(row.publishAt).getTime() >= MINUTE, true);
      // Still listed as pending meanwhile.
      assert.equal((await admin('GET', `/forms/forms/${form.id}`)).body.data.schedules.length, 1);

      assert.deepEqual(await runAt(HOUR + 30_000), [], 'not before the backoff');
      assert.equal((await runAt(HOUR + MINUTE + 1000))[0].outcome, 'retry');
      assert.deepEqual(await runAt(HOUR + 3 * MINUTE), [], 'waits 5 minutes after the second run');
      assert.equal((await runAt(HOUR + 7 * MINUTE))[0].outcome, 'retry');
      assert.deepEqual(await runAt(HOUR + 15 * MINUTE), [], 'waits 15 minutes after the third run');
      const last = await runAt(HOUR + 23 * MINUTE);
      assert.equal(last[0].outcome, 'failed');
      assert.equal(failures, 4, 'one run and 3 retries');
      assert.deepEqual(await runAt(2 * DAY), [], 'never again');

      row = await strapi.db.query(SCHEDULE).findOne({ where: { id } });
      assert.equal(row.scheduleState, 'failed');
      const got = await admin('GET', `/forms/forms/${form.id}`);
      assert.deepEqual(got.body.data.schedules, []);
      assert.equal(got.body.data.failedSchedules.length, 1);
      const [failed] = got.body.data.failedSchedules;
      assert.equal(failed.id, String(id));
      assert.equal(failed.action, 'publish');
      assert.equal(failed.publishAt, scheduled.body.data.schedules[0].publishAt);
      assert.equal(failed.error, 'storage unavailable');
      assert.ok(failed.failedAt);
      assert.equal(got.body.data.version, 1);
      const audit = await logged({ action: 'update', contentType: FORM, entryRef: String(form.id), actorType: 'system' });
      assert.ok(audit.some((entry: { label: string }) => entry.label === 'scheduled publish failed: storage unavailable'));

      // In the homepage widget's failures.
      const widget = await admin('GET', '/publish-schedule/upcoming?days=7');
      assert.ok(widget.body.data.failed.some((item: { id: string; contentType: string; url: string }) => item.id === `form-schedule:${id}` && item.url === `/plugins/forms/forms/${form.id}`));

      // Dismissed with DELETE.
      const dismissed = await admin('DELETE', `/forms/forms/${form.id}/schedule/${id}`);
      assert.equal(dismissed.status, 200);
      assert.deepEqual(dismissed.body.data.failedSchedules, []);
    } finally {
      forms.publish = publish;
    }
  });

  it('a retry that succeeds publishes', async () => {
    const form = await createForm();
    await admin('PUT', `/forms/forms/${form.id}`, { definition: definitionWith('name', 'retried') });
    await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) });
    const forms = strapi.plugin('forms').service('forms');
    const publish = forms.publish;
    forms.publish = async () => {
      forms.publish = publish;
      throw new Error('once');
    };
    try {
      assert.equal((await runAt(HOUR))[0].outcome, 'retry');
      assert.equal((await runAt(HOUR + 2 * MINUTE))[0].outcome, 'done');
      assert.deepEqual(fieldsOf((await publicGet(`/api/forms/${form.slug}`)).body), ['name', 'retried']);
    } finally {
      forms.publish = publish;
    }
  });

  it('runs are claimed: a schedule taken by a replica is not run by another', async () => {
    const form = await createForm();
    const scheduled = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR) });
    const id = Number(scheduled.body.data.schedules[0].id);
    const now = new Date(Date.now() + HOUR + MINUTE);
    assert.equal(await schedules().claim({ id, attempts: 0 }, now, 'replica-a'), true);
    assert.equal(await schedules().claim({ id, attempts: 0 }, now, 'replica-b'), false);
    assert.deepEqual(await schedules().runDue(now, 'replica-b'), []);
    // Left running by a process that died: picked up again after 10 minutes.
    const results = await schedules().runDue(new Date(now.getTime() + 11 * MINUTE), 'replica-b');
    assert.deepEqual(results.map((result: { outcome: string }) => result.outcome), ['done']);
  });
});

describe('homepage widget', () => {
  it('lists upcoming form schedules with the entries\' ones', async () => {
    const form = await createForm();
    const scheduled = await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(HOUR), action: 'close' });
    await admin('POST', `/forms/forms/${form.id}/schedule`, { publishAt: at(30 * DAY), action: 'open' });
    const widget = await admin('GET', '/publish-schedule/upcoming?days=7');
    assert.equal(widget.status, 200);
    const items = widget.body.data.upcoming.filter((item: { contentType: string }) => item.contentType === FORM);
    assert.equal(items.length, 1, 'only the next 7 days');
    assert.deepEqual(
      { id: items[0].id, action: items[0].action, at: items[0].at, title: items[0].title, typeLabel: items[0].typeLabel, url: items[0].url, status: items[0].status, scheduledBy: items[0].scheduledBy },
      {
        id: `form-schedule:${scheduled.body.data.schedules[0].id}`,
        action: 'close',
        at: scheduled.body.data.schedules[0].publishAt,
        title: form.name,
        typeLabel: 'Form',
        url: `/plugins/forms/forms/${form.id}`,
        status: 'pending',
        scheduledBy: 'Ada Admin (admin@example.com)',
      },
    );
    // A forms-only role sees the widget (forms schedules only).
    const formsOnly = await adminWith('sched-widget@example.com', ['plugin::forms.forms.manage']);
    const own = await admin('GET', '/publish-schedule/upcoming?days=7', undefined, formsOnly.token);
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.ok(own.body.data.upcoming.every((item: { contentType: string }) => item.contentType === FORM));
    // Without any permission: still 403.
    const none = await adminWith('sched-widget-none@example.com', []);
    assert.equal((await admin('GET', '/publish-schedule/upcoming?days=7', undefined, none.token)).status, 403);
  });
});
