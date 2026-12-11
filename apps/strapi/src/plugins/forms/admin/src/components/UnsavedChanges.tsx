/**
 * One "unsaved changes" guard per screen. React Router allows a single
 * active `useBlocker`, so parts of a screen with their own unsaved state
 * (the builder's draft, the settings form) register here and this one
 * blocker asks before leaving to another page (the CM's dialog), and the
 * browser asks before closing or reloading the tab. Switching tabs of the
 * same form (`?tab=`) is let through: each part keeps its own draft.
 *
 *   <UnsavedChangesProvider>…</UnsavedChangesProvider>
 *   useUnsavedChanges(() => dirty, () => discard())
 */
import * as React from 'react';

import { Button, Dialog, Typography } from '@strapi/design-system';
import { WarningCircle } from '@strapi/icons';
import { useBlocker } from 'react-router-dom';

import { useT } from '../utils/i18n';

interface Entry {
  when: () => boolean;
  onLeave?: () => void;
}

interface Registry {
  register: (id: string, entry: React.MutableRefObject<Entry>) => () => void;
}

const Context = React.createContext<Registry | null>(null);

/** Whether a guard provider is above (parts then register instead of blocking themselves). */
export const useHasUnsavedChangesProvider = () => React.useContext(Context) !== null;

export function UnsavedChangesProvider({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const entries = React.useRef(new Map<string, React.MutableRefObject<Entry>>());
  const dirty = () => [...entries.current.values()].some((entry) => entry.current.when());
  const registry = React.useMemo<Registry>(
    () => ({
      register: (id, entry) => {
        entries.current.set(id, entry);
        return () => {
          entries.current.delete(id);
        };
      },
    }),
    [],
  );
  const blocker = useBlocker(({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname && dirty());

  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Context.Provider value={registry}>
      {children}
      {blocker.state === 'blocked' && (
        <Dialog.Root open onOpenChange={(open: boolean) => !open && blocker.reset?.()}>
          <Dialog.Content>
            <Dialog.Header>{t('settings.leaveTitle', 'Unsaved changes')}</Dialog.Header>
            <Dialog.Body icon={<WarningCircle width="24px" height="24px" fill="danger600" />}>
              <Typography textAlign="center">{t('builder.leave', 'Some changes are not saved yet. Leave anyway? (They stay in this tab and come back when you return.)')}</Typography>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.Cancel>
                <Button fullWidth variant="tertiary">
                  {t('settings.stay', 'Stay')}
                </Button>
              </Dialog.Cancel>
              <Button
                fullWidth
                variant="danger"
                onClick={() => {
                  for (const entry of entries.current.values()) if (entry.current.when()) entry.current.onLeave?.();
                  blocker.proceed?.();
                }}
              >
                {t('settings.leave', 'Leave without saving')}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </Context.Provider>
  );
}

/** Registers unsaved state with the screen's guard (does nothing without a provider). */
export function useUnsavedChanges(when: () => boolean, onLeave?: () => void) {
  const registry = React.useContext(Context);
  const id = React.useId();
  const entry = React.useRef<Entry>({ when, onLeave });
  entry.current = { when, onLeave };
  React.useEffect(() => registry?.register(id, entry), [registry, id]);
}
