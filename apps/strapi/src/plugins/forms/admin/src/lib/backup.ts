/**
 * A copy of the draft being edited in the tab's sessionStorage, written
 * while there are unsaved changes and dropped once they are saved: after a
 * crash or a reload, the builder restores it. `baseUpdatedAt` is the server
 * version it was edited from, so a restore on top of someone else's save
 * ends in the conflict dialog instead of overwriting it silently.
 */
import type { FormDefinition } from '@cms/forms';

import { parseDefinition } from './json.ts';

export interface DraftBackup {
  definition: FormDefinition;
  baseUpdatedAt: string | null;
  savedAt: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Backups older than this are dropped (a forgotten tab). */
export const BACKUP_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export const backupKey = (formId: number | string) => `cms-forms:draft:${formId}`;

const storage = (): Store | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

export function writeBackup(formId: number | string, backup: Omit<DraftBackup, 'savedAt'>, store: Store | null = storage(), now = Date.now()): void {
  try {
    store?.setItem(backupKey(formId), JSON.stringify({ ...backup, savedAt: now }));
  } catch {
    // Full or disabled storage: the autosave still runs.
  }
}

/** The backup of a form, when there is a usable one. */
export function readBackup(formId: number | string, store: Store | null = storage(), now = Date.now()): DraftBackup | null {
  let raw: string | null = null;
  try {
    raw = store?.getItem(backupKey(formId)) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<DraftBackup>;
    const parsed = parseDefinition(JSON.stringify(value.definition ?? null));
    if (!parsed.ok || typeof value.savedAt !== 'number' || now - value.savedAt > BACKUP_MAX_AGE_MS) {
      clearBackup(formId, store);
      return null;
    }
    return { definition: parsed.definition, baseUpdatedAt: typeof value.baseUpdatedAt === 'string' ? value.baseUpdatedAt : null, savedAt: value.savedAt };
  } catch {
    clearBackup(formId, store);
    return null;
  }
}

export function clearBackup(formId: number | string, store: Store | null = storage()): void {
  try {
    store?.removeItem(backupKey(formId));
  } catch {
    // Nothing to do.
  }
}

/** Whether a backup holds changes the server's draft does not have. */
export const backupDiffers = (backup: DraftBackup, server: FormDefinition) => JSON.stringify(backup.definition) !== JSON.stringify(server);
