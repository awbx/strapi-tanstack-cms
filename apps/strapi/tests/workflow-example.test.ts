/**
 * workflow-example integration tests: Strapi in-process on a temp SQLite file
 * (config/env/test/plugins.ts turns the plugin on), everything over HTTP:
 * reference data and nested populate, drafts and validation, the state
 * machine, ownership (submitter, watchers, strangers), component relation
 * checks, comments and their authors, SSE (same replica and the cross-replica
 * poll) and the admin permissions.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { client, startStrapi } from './harness.ts';

const REQUEST = 'plugin::workflow-example.request';
const EQUIPMENT = 'plugin::workflow-example.equipment';

let app: Awaited<ReturnType<typeof startStrapi>>;
let api: ReturnType<typeof client>;
let seq = 0;
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq += 1)}`;

type Session = { jwt: string; user: { id: number; email: string; username: string } };

async function signIn(): Promise<Session> {
  const address = `${unique('wf')}@example.com`;
  assert.equal((await api.post('/api/auth/magic-link/send', { email: address })).status, 204);
  const sent = app.strapi.config.get('plugin::auth-extras').magicLink.sendMagicLink.sent;
  const { token } = sent.filter((m: { email: string }) => m.email === address).at(-1);
  const res = await api.post('/api/auth/magic-link/verify', { token });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

async function adminSession(roleCode: string) {
  const role = await app.strapi.db.query('admin::role').findOne({ where: { code: roleCode } });
  const email = `${unique('staff')}@example.com`;
  const password = 'Staff-password-1';
  await app.strapi.service('admin::user').create({ email, firstname: 'Sam', lastname: 'Staff', password, isActive: true, roles: [role.id] });
  const res = await api.post('/admin/login', { email, password });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { token: res.body.data.token as string, email };
}

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

let sites: Array<{ documentId: string; name: string; locations: Array<{ documentId: string; name: string; kind: string }> }>;
let equipment: Array<{ documentId: string; name: string; stock: number }>;
let editor: { token: string; email: string };

const complete = (overrides: Record<string, unknown> = {}) => ({
  kind: 'room',
  title: 'Team offsite planning',
  description: 'Half a day with the whole team.',
  neededOn: inDays(7),
  location: sites[0].locations[0].documentId,
  contactName: 'Ada Lovelace',
  contactEmail: 'ada@example.com',
  contactPhone: '+212612345678',
  ...overrides,
});

const errorPaths = (body: { error?: { details?: { errors?: Array<{ path: string[] }> } } }) =>
  (body.error?.details?.errors ?? []).map((e) => e.path.join('.')).sort();

async function createRequest(session: Session, data: Record<string, unknown> = complete()) {
  const res = await api.post('/api/workflow-example/requests', { data }, { token: session.jwt });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

const staff = (method: 'GET' | 'POST', path: string, body?: unknown, token = editor.token) =>
  api.request(method, `/workflow-example${path}`, { body, token });

/** An open SSE stream: collects events, `next(event)` waits for the next one of that name. */
async function openStream(documentId: string, jwt: string) {
  const controller = new AbortController();
  const res = await fetch(`${app.url}/api/workflow-example/requests/${documentId}/events`, {
    headers: { authorization: `Bearer ${jwt}`, accept: 'text/event-stream' },
    signal: controller.signal,
  });
  const events: Array<{ event: string; data: any }> = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  const waiters: Array<() => void> = [];
  let raw = '';
  if (res.ok && res.body) {
    (async () => {
      const decoder = new TextDecoder();
      try {
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          raw += decoder.decode(chunk, { stream: true });
          let index;
          while ((index = raw.indexOf('\n\n')) >= 0) {
            const block = raw.slice(0, index);
            raw = raw.slice(index + 2);
            const event = /^event: (.+)$/m.exec(block)?.[1];
            const data = /^data: (.+)$/m.exec(block)?.[1];
            if (event && data) events.push({ event, data: JSON.parse(data) });
            waiters.splice(0).forEach((wake) => wake());
          }
        }
      } catch {
        // aborted
      }
    })();
  }
  let read = 0;
  return {
    res,
    events,
    async next(name: string, timeout = 3000) {
      const deadline = Date.now() + timeout;
      for (;;) {
        const found = events.slice(read).findIndex((e) => e.event === name);
        if (found >= 0) {
          read += found + 1;
          return events[read - 1].data;
        }
        if (Date.now() > deadline) throw new Error(`no "${name}" event within ${timeout} ms (got ${JSON.stringify(events)})`);
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
          setTimeout(resolve, 50);
        });
      }
    },
    close: () => controller.abort(),
  };
}

before(async () => {
  app = await startStrapi();
  api = client(app.url);
  const owner = await signIn();
  sites = (await api.get('/api/workflow-example/sites', { token: owner.jwt })).body.data;
  equipment = (await api.get('/api/workflow-example/equipment', { token: owner.jwt })).body.data;
  editor = await adminSession('strapi-editor');
});

after(async () => {
  await app?.stop();
});

describe('reference data', () => {
  it('seeds 2 sites with 5 locations and 6 equipment items, once', () => {
    assert.equal(sites.length, 2);
    assert.equal(sites.flatMap((s) => s.locations).length, 5);
    assert.equal(equipment.length, 6);
  });

  it('returns sites with their locations in one populated query', () => {
    const hq = sites.find((s) => s.name === 'Headquarters')!;
    assert.deepEqual(Object.keys(hq).sort(), ['address', 'documentId', 'locations', 'name']);
    assert.deepEqual(Object.keys(hq.locations[0]).sort(), ['capacity', 'documentId', 'kind', 'name']);
  });

  it('needs a signed-in user', async () => {
    assert.equal((await api.get('/api/workflow-example/sites')).status, 403);
    assert.equal((await api.get('/api/workflow-example/requests')).status, 403);
  });
});

describe('drafts and validation', () => {
  it('creates a draft with any subset of valid fields and the kind', async () => {
    const owner = await signIn();
    const draft = await createRequest(owner, { kind: 'equipment', title: 'Laptops for interns' });
    assert.equal(draft.status, 'draft');
    assert.equal(draft.access, 'owner');
    assert.deepEqual(draft.items, []);
    assert.equal(draft.location, null);
    assert.equal('submitter' in draft, false);
  });

  it('refuses invalid fields with paths relative to data', async () => {
    const owner = await signIn();
    const res = await api.post(
      '/api/workflow-example/requests',
      { data: { kind: 'room', title: 'x', neededOn: '2000-01-01', contactEmail: 'nope', extra: true } },
      { token: owner.jwt },
    );
    assert.equal(res.status, 400);
    assert.deepEqual(errorPaths(res.body), ['', 'contactEmail', 'neededOn', 'title']);
    const missingKind = await api.post('/api/workflow-example/requests', { data: { title: 'No kind' } }, { token: owner.jwt });
    assert.deepEqual(errorPaths(missingKind.body), ['kind']);
  });

  it('accepts today as the needed date', async () => {
    const owner = await signIn();
    const draft = await createRequest(owner, { kind: 'room', neededOn: today() });
    assert.equal(draft.neededOn, today());
  });

  it('submits only a complete request, with field errors otherwise', async () => {
    const owner = await signIn();
    const draft = await createRequest(owner, { kind: 'room', title: 'Board meeting' });
    const incomplete = await api.post(`/api/workflow-example/requests/${draft.documentId}/submit`, undefined, { token: owner.jwt });
    assert.equal(incomplete.status, 400);
    assert.deepEqual(errorPaths(incomplete.body), ['contactEmail', 'contactName', 'location', 'neededOn']);

    const updated = await api.request('PUT', `/api/workflow-example/requests/${draft.documentId}`, {
      body: { data: complete({ title: 'Board meeting' }) },
      token: owner.jwt,
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    const submitted = await api.post(`/api/workflow-example/requests/${draft.documentId}/submit`, undefined, { token: owner.jwt });
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body));
    assert.equal(submitted.body.data.status, 'submitted');
    assert.equal(submitted.body.data.history.length, 1);
    assert.deepEqual(
      { from: submitted.body.data.history[0].from, to: submitted.body.data.history[0].to, by: submitted.body.data.history[0].by },
      { from: 'draft', to: 'submitted', by: 'user' },
    );

    const edit = await api.request('PUT', `/api/workflow-example/requests/${draft.documentId}`, { body: { data: { title: 'Too late' } }, token: owner.jwt });
    assert.equal(edit.status, 400);
    assert.equal(edit.body.error.details.code, 'not_editable');
    const again = await api.post(`/api/workflow-example/requests/${draft.documentId}/submit`, undefined, { token: owner.jwt });
    assert.equal(again.body.error.details.code, 'invalid_transition');
  });
});

describe('relations', () => {
  it('populates location → site, items → equipment and tags, nested', async () => {
    const owner = await signIn();
    const category = await app.strapi.documents('api::category.category').create({ data: { name: unique('Tag'), slug: unique('tag') } });
    const laptop = equipment.find((e) => e.name === 'Laptop')!;
    const draft = await createRequest(owner, {
      kind: 'equipment',
      title: 'Kit for the workshop',
      items: [{ equipment: laptop.documentId, quantity: 2, note: 'With chargers' }],
      tags: [category.documentId],
      location: sites[1].locations[0].documentId,
    });
    assert.deepEqual(draft.items, [{ equipment: { documentId: laptop.documentId, name: 'Laptop', sku: 'EQ-LAPTOP' }, quantity: 2, note: 'With chargers' }]);
    assert.deepEqual(draft.tags, [{ documentId: category.documentId, name: category.name, slug: category.slug }]);
    assert.deepEqual(Object.keys(draft.location).sort(), ['capacity', 'documentId', 'kind', 'name', 'site']);
    assert.deepEqual(draft.location.site, { documentId: sites.find((s) => s.locations.some((l) => l.documentId === draft.location.documentId))!.documentId, name: draft.location.site.name });
  });

  it('checks the component relation: the equipment exists, the quantity is in stock', async () => {
    const owner = await signIn();
    const projector = equipment.find((e) => e.name === 'Projector')!;
    const res = await api.post(
      '/api/workflow-example/requests',
      {
        data: {
          kind: 'equipment',
          items: [
            { equipment: projector.documentId, quantity: projector.stock + 1 },
            { equipment: 'a'.repeat(24), quantity: 1 },
          ],
          location: 'b'.repeat(24),
          tags: ['c'.repeat(24)],
        },
      },
      { token: owner.jwt },
    );
    assert.equal(res.status, 400);
    assert.deepEqual(errorPaths(res.body), ['items.0.quantity', 'items.1.equipment', 'location', 'tags.0']);

    // Stock checked again on submit: it may have dropped since the draft was saved.
    const draft = await createRequest(owner, {
      ...complete({ kind: 'equipment', location: undefined }),
      items: [{ equipment: projector.documentId, quantity: projector.stock }],
    });
    await app.strapi.db.query(EQUIPMENT).update({ where: { documentId: projector.documentId }, data: { stock: 0 } });
    try {
      const submit = await api.post(`/api/workflow-example/requests/${draft.documentId}/submit`, undefined, { token: owner.jwt });
      assert.equal(submit.status, 400);
      assert.deepEqual(errorPaths(submit.body), ['items.0.quantity']);
    } finally {
      await app.strapi.db.query(EQUIPMENT).update({ where: { documentId: projector.documentId }, data: { stock: projector.stock } });
    }
  });

  it('equipment requests need an item, rooms and events a location', async () => {
    const owner = await signIn();
    const draft = await createRequest(owner, complete({ kind: 'equipment', location: null }));
    const res = await api.post(`/api/workflow-example/requests/${draft.documentId}/submit`, undefined, { token: owner.jwt });
    assert.deepEqual(errorPaths(res.body), ['items']);
  });
});

describe('ownership', () => {
  it('hides other people’s requests (404), lists only mine and watched', async () => {
    const owner = await signIn();
    const stranger = await signIn();
    const request = await createRequest(owner);
    const base = `/api/workflow-example/requests/${request.documentId}`;
    assert.equal((await api.get(base, { token: stranger.jwt })).status, 404);
    assert.equal((await api.request('PUT', base, { body: { data: { title: 'Mine now' } }, token: stranger.jwt })).status, 404);
    assert.equal((await api.post(`${base}/submit`, undefined, { token: stranger.jwt })).status, 404);
    assert.equal((await api.post(`${base}/comments`, { data: { body: 'Hi' } }, { token: stranger.jwt })).status, 404);
    assert.equal((await api.get(`${base}/events`, { token: stranger.jwt })).status, 404);
    const list = await api.get('/api/workflow-example/requests', { token: stranger.jwt });
    assert.equal(list.body.data.some((r: { documentId: string }) => r.documentId === request.documentId), false);
  });

  it('watchers read, comment and follow, but only the submitter edits and submits', async () => {
    const owner = await signIn();
    const watcher = await signIn();
    const request = await createRequest(owner, complete({ watchers: [watcher.user.email.toUpperCase(), owner.user.email] }));
    assert.deepEqual(request.watchers, [{ name: watcher.user.username, email: watcher.user.email }]);

    const base = `/api/workflow-example/requests/${request.documentId}`;
    const seen = await api.get(base, { token: watcher.jwt });
    assert.equal(seen.status, 200);
    assert.equal(seen.body.data.access, 'watcher');
    assert.deepEqual(seen.body.data.watchers, [{ name: watcher.user.username }]);
    const list = await api.get('/api/workflow-example/requests', { token: watcher.jwt });
    assert.equal(list.body.data[0].documentId, request.documentId);

    assert.equal((await api.request('PUT', base, { body: { data: { title: 'Watcher edit' } }, token: watcher.jwt })).status, 403);
    assert.equal((await api.post(`${base}/submit`, undefined, { token: watcher.jwt })).status, 403);
    assert.equal((await api.post(`${base}/comments`, { data: { body: 'Count me in' } }, { token: watcher.jwt })).status, 201);
    const stream = await openStream(request.documentId, watcher.jwt);
    try {
      assert.equal(stream.res.status, 200);
      assert.equal((await stream.next('status')).status, 'draft');
    } finally {
      stream.close();
    }
  });

  it('refuses unknown watcher emails', async () => {
    const owner = await signIn();
    const res = await api.post('/api/workflow-example/requests', { data: { kind: 'room', watchers: ['nobody@example.com'] } }, { token: owner.jwt });
    assert.deepEqual(errorPaths(res.body), ['watchers.0']);
  });
});

describe('state machine (staff, admin API)', () => {
  it('walks submitted → in_review → changes_requested → submitted → in_review → approved', async () => {
    const owner = await signIn();
    const request = await createRequest(owner);
    const id = request.documentId;
    await api.post(`/api/workflow-example/requests/${id}/submit`, undefined, { token: owner.jwt });

    const skip = await staff('POST', `/requests/${id}/transition`, { to: 'approved' });
    assert.equal(skip.status, 400);
    assert.equal(skip.body.error.details.code, 'invalid_transition');

    const review = await staff('POST', `/requests/${id}/transition`, { to: 'in_review' });
    assert.equal(review.status, 200, JSON.stringify(review.body));
    assert.deepEqual(review.body.data.reviewer, { name: 'Sam Staff' });
    assert.deepEqual(review.body.data.transitions.map((t: { to: string }) => t.to), ['changes_requested', 'approved', 'rejected']);

    const noNote = await staff('POST', `/requests/${id}/transition`, { to: 'changes_requested' });
    assert.equal(noNote.body.error.details.code, 'note_required');
    const changes = await staff('POST', `/requests/${id}/transition`, { to: 'changes_requested', note: 'Pick a bigger room' });
    assert.equal(changes.body.data.status, 'changes_requested');

    const mine = await api.get(`/api/workflow-example/requests/${id}`, { token: owner.jwt });
    assert.equal(mine.body.data.lastNote, 'Pick a bigger room');
    assert.equal(mine.body.data.reviewer.name, 'Sam Staff');
    const edit = await api.request('PUT', `/api/workflow-example/requests/${id}`, {
      body: { data: { location: sites[0].locations[1].documentId } },
      token: owner.jwt,
    });
    assert.equal(edit.status, 200);
    const resubmitted = await api.post(`/api/workflow-example/requests/${id}/submit`, undefined, { token: owner.jwt });
    assert.equal(resubmitted.body.data.status, 'submitted');
    assert.equal(resubmitted.body.data.lastNote, null);

    await staff('POST', `/requests/${id}/transition`, { to: 'in_review' });
    const approved = await staff('POST', `/requests/${id}/transition`, { to: 'approved', note: 'Enjoy' });
    assert.equal(approved.body.data.status, 'approved');
    assert.deepEqual(
      approved.body.data.history.map((h: { to: string; by: string }) => `${h.by}:${h.to}`),
      ['user:submitted', 'staff:in_review', 'staff:changes_requested', 'user:submitted', 'staff:in_review', 'staff:approved'],
    );
    // Final: nothing more.
    assert.deepEqual(approved.body.data.transitions, []);
  });

  it('a user cannot move a request as staff', async () => {
    const owner = await signIn();
    const request = await createRequest(owner);
    const res = await api.post(`/workflow-example/requests/${request.documentId}/transition`, { to: 'in_review' }, { token: owner.jwt });
    assert.equal(res.status, 401);
  });

  it('guards concurrent transitions: the second one is refused', async () => {
    const owner = await signIn();
    const request = await createRequest(owner);
    await api.post(`/api/workflow-example/requests/${request.documentId}/submit`, undefined, { token: owner.jwt });
    const results = await Promise.all([
      staff('POST', `/requests/${request.documentId}/transition`, { to: 'in_review' }),
      staff('POST', `/requests/${request.documentId}/transition`, { to: 'in_review' }),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  });
});

describe('admin permissions', () => {
  it('editors read and review (granted at first boot); authors get 403', async () => {
    const author = await adminSession('strapi-author');
    assert.equal((await staff('GET', '/requests', undefined, author.token)).status, 403);
    assert.equal((await staff('GET', '/stats', undefined, author.token)).status, 403);
    assert.equal((await staff('GET', '/requests', undefined)).status, 200);
    const permissions = await app.strapi.db.query('admin::permission').findMany({
      where: { action: { $startsWith: 'plugin::workflow-example.' }, role: { code: 'strapi-editor' } },
    });
    assert.deepEqual(permissions.map((p: { action: string }) => p.action).sort(), ['plugin::workflow-example.read', 'plugin::workflow-example.review']);
  });

  it('read without review cannot transition', async () => {
    const roleService = app.strapi.service('admin::role');
    const role = await roleService.create({ name: unique('Readers'), description: 'read only' });
    await roleService.addPermissions(role.id, [{ action: 'plugin::workflow-example.read', subject: null, properties: {}, conditions: [] }]);
    const reader = await adminSession(role.code);
    const owner = await signIn();
    const request = await createRequest(owner);
    await api.post(`/api/workflow-example/requests/${request.documentId}/submit`, undefined, { token: owner.jwt });
    assert.equal((await staff('GET', `/requests/${request.documentId}`, undefined, reader.token)).status, 200);
    assert.equal((await staff('POST', `/requests/${request.documentId}/transition`, { to: 'in_review' }, reader.token)).status, 403);
  });

  it('stats count requests per status and list the newest submitted', async () => {
    const owner = await signIn();
    const request = await createRequest(owner, complete({ title: 'Newest submitted' }));
    await api.post(`/api/workflow-example/requests/${request.documentId}/submit`, undefined, { token: owner.jwt });
    const stats = await staff('GET', '/stats');
    assert.equal(stats.status, 200);
    assert.ok(stats.body.data.counts.submitted >= 1);
    assert.equal(stats.body.data.newest[0].documentId, request.documentId);
    const list = await staff('GET', '/requests?status=submitted&pageSize=5');
    assert.ok(list.body.data.every((r: { status: string }) => r.status === 'submitted'));
    assert.equal(list.body.meta.pagination.pageSize, 5);
  });
});

describe('comments', () => {
  it('names authors without exposing emails', async () => {
    const owner = await signIn();
    const watcher = await signIn();
    const request = await createRequest(owner, complete({ watchers: [watcher.user.email] }));
    const id = request.documentId;
    await api.post(`/api/workflow-example/requests/${id}/comments`, { data: { body: 'From the owner' } }, { token: owner.jwt });
    await api.post(`/api/workflow-example/requests/${id}/comments`, { data: { body: 'From a watcher' } }, { token: watcher.jwt });
    const staffComment = await staff('POST', `/requests/${id}/comments`, { body: 'From staff' });
    assert.equal(staffComment.status, 201);

    const seen = await api.get(`/api/workflow-example/requests/${id}`, { token: watcher.jwt });
    const comments = seen.body.data.comments;
    assert.deepEqual(
      comments.map((c: { body: string; authorName: string; authorType: string; mine: boolean }) => [c.body, c.authorName, c.authorType, c.mine]),
      [
        ['From the owner', owner.user.username, 'user', false],
        ['From a watcher', watcher.user.username, 'user', true],
        ['From staff', 'Sam Staff', 'staff', false],
      ],
    );
    const text = JSON.stringify(seen.body);
    assert.equal(text.includes(owner.user.email), false, 'the owner’s email leaked to a watcher');
    assert.equal(text.includes(editor.email), false, 'the staff email leaked');
    for (const comment of comments) assert.deepEqual(Object.keys(comment).sort(), ['authorName', 'authorType', 'body', 'createdAt', 'documentId', 'mine']);

    const empty = await api.post(`/api/workflow-example/requests/${id}/comments`, { data: { body: '   ' } }, { token: owner.jwt });
    assert.deepEqual(errorPaths(empty.body), ['body']);
  });
});

describe('server-sent events', () => {
  it('sends the status on connect, on every transition and new comments', async () => {
    const owner = await signIn();
    const request = await createRequest(owner);
    const id = request.documentId;
    const stream = await openStream(id, owner.jwt);
    try {
      assert.equal(stream.res.status, 200);
      assert.match(stream.res.headers.get('content-type') ?? '', /^text\/event-stream/);
      assert.equal(stream.res.headers.get('cache-control'), 'no-cache, no-transform');
      assert.equal(stream.res.headers.get('x-accel-buffering'), 'no');
      assert.equal((await stream.next('status')).status, 'draft');

      await api.post(`/api/workflow-example/requests/${id}/submit`, undefined, { token: owner.jwt });
      assert.equal((await stream.next('status')).status, 'submitted');
      await staff('POST', `/requests/${id}/transition`, { to: 'in_review' });
      assert.equal((await stream.next('status')).status, 'in_review');
      await staff('POST', `/requests/${id}/transition`, { to: 'rejected', note: 'Room closed that week' });
      assert.deepEqual(
        (({ status, lastNote }) => ({ status, lastNote }))(await stream.next('status')),
        { status: 'rejected', lastNote: 'Room closed that week' },
      );

      await staff('POST', `/requests/${id}/comments`, { body: 'Sorry about that' });
      const comment = await stream.next('comment');
      assert.equal(comment.body, 'Sorry about that');
      assert.equal(comment.authorName, 'Sam Staff');
    } finally {
      stream.close();
    }
  });

  it('notices a change made by another replica (the updatedAt poll)', async () => {
    const owner = await signIn();
    const request = await createRequest(owner);
    await api.post(`/api/workflow-example/requests/${request.documentId}/submit`, undefined, { token: owner.jwt });
    const stream = await openStream(request.documentId, owner.jwt);
    try {
      assert.equal((await stream.next('status')).status, 'submitted');
      // Written straight to the database, as another replica would: no in-process notify.
      await app.strapi.db.query(REQUEST).updateMany({
        where: { documentId: request.documentId },
        data: { requestStatus: 'in_review', updatedAt: new Date(Date.now() + 1000) },
      });
      assert.equal((await stream.next('status', 3000)).status, 'in_review');
    } finally {
      stream.close();
    }
  });

  it('closes the subscription when the client goes away', async () => {
    const owner = await signIn();
    const request = await createRequest(owner);
    const events = app.strapi.plugin('workflow-example').service('events');
    const before = events.openStreams();
    const stream = await openStream(request.documentId, owner.jwt);
    await stream.next('status');
    assert.equal(events.openStreams(), before + 1);
    stream.close();
    for (let i = 0; i < 50 && events.openStreams() !== before; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.equal(events.openStreams(), before);
  });
});
