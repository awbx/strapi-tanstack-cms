/**
 * The event hub behind `GET /requests/:documentId/events` (SSE).
 *
 * Two ways a stream learns that its request changed:
 * 1. In-process: every change made through the requests service calls
 *    `notify(documentId)` (an EventEmitter), so a stream on the same replica
 *    hears it at once.
 * 2. Across replicas: one poller per replica (not per stream) reads the
 *    `updated_at` of every request that has an open stream here, every
 *    `pollInterval` ms (one indexed query for all of them), and notifies the
 *    ones that changed. A change made on another replica reaches the stream
 *    within that interval. Comments bump `updated_at` for this reason.
 *
 * Why polling rather than Postgres LISTEN/NOTIFY: it works on every database
 * Strapi supports (SQLite in tests and dev), needs no dedicated connection
 * outside knex's pool, and survives a dropped connection without reconnect
 * logic. The cost is one small query per replica per interval while streams
 * are open, and up to `pollInterval` of delay across replicas. With Postgres
 * only and many streams, LISTEN/NOTIFY is the upgrade path: `notify()` would
 * `NOTIFY workflow_example, '<documentId>'` and a listener connection would
 * replace the poller.
 *
 * Listeners only learn "something changed": each stream re-reads the request
 * (with the viewer's access) and sends what is new, so a change seen twice
 * (emitter, then poller) is sent once.
 */
import { EventEmitter } from 'node:events';

import { REQUEST_UID } from '../content-types';
import { getConfig } from '../utils';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Strapi = any;

export default ({ strapi }: { strapi: Strapi }) => {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  /** documentId -> [open streams, last seen updated_at] */
  const watched = new Map<string, { streams: number; updatedAt: string | undefined }>();
  let timer: NodeJS.Timeout | undefined;
  let polling = false;

  async function poll() {
    if (polling || !watched.size) return;
    polling = true;
    try {
      const ids = [...watched.keys()];
      const rows = await strapi.db.query(REQUEST_UID).findMany({ where: { documentId: { $in: ids } }, select: ['documentId', 'updatedAt'] });
      for (const row of rows) {
        const entry = watched.get(row.documentId);
        const updatedAt = new Date(row.updatedAt).toISOString();
        if (!entry) continue;
        if (entry.updatedAt !== undefined && entry.updatedAt !== updatedAt) emitter.emit(row.documentId);
        entry.updatedAt = updatedAt;
      }
    } catch (error) {
      strapi.log.warn(`[workflow-example] SSE poll failed: ${(error as Error).message}`);
    } finally {
      polling = false;
    }
  }

  function startPolling() {
    if (timer) return;
    timer = setInterval(poll, getConfig().pollInterval);
    timer.unref();
  }

  function stopPollingIfIdle() {
    if (watched.size || !timer) return;
    clearInterval(timer);
    timer = undefined;
  }

  return {
    /** A request changed on this replica. */
    notify(documentId: string) {
      emitter.emit(documentId);
    },

    /** Calls `onChange` whenever the request changes, here or on another replica. Returns the unsubscribe. */
    subscribe(documentId: string, updatedAt: string, onChange: () => void): () => void {
      emitter.on(documentId, onChange);
      // The baseline is what the stream last read: a change between that read
      // and the first poll is still noticed.
      const entry = watched.get(documentId) ?? { streams: 0, updatedAt };
      entry.streams += 1;
      watched.set(documentId, entry);
      startPolling();
      return () => {
        emitter.off(documentId, onChange);
        const current = watched.get(documentId);
        if (current && (current.streams -= 1) <= 0) watched.delete(documentId);
        stopPollingIfIdle();
      };
    },

    /** Open streams on this replica (tests, metrics). */
    openStreams(): number {
      let total = 0;
      for (const entry of watched.values()) total += entry.streams;
      return total;
    },

    /** Runs one poll now (tests). */
    poll,

    destroy() {
      if (timer) clearInterval(timer);
      timer = undefined;
      watched.clear();
      emitter.removeAllListeners();
    },
  };
};
