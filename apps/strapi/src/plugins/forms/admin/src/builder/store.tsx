/**
 * The builder's state outside React's render tree: the history reducer
 * (lib/history) in a tiny store that components subscribe to by slice
 * (`useBuilder(state => state.selection)`), so typing in the property panel
 * re-renders the panel and the one canvas row it changes, not the whole
 * screen. Also the editing context (language, read-only) and the debounced
 * definition check with its canvas marks.
 */
import * as React from 'react';

import { useNotification } from '@strapi/strapi/admin';

import { BuilderError, validateDefinition, type DefinitionReport, type FormDefinition } from '@cms/forms';

import { reducer, type Action, type BuilderState, type Change } from '../lib/history';
import { computeMarks, type Marks } from '../lib/marks';

export interface BuilderStore {
  getState: () => BuilderState;
  dispatch: (action: Action) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createBuilderStore(initial: BuilderState): BuilderStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    dispatch(action) {
      const next = reducer(state, action);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const StoreContext = React.createContext<BuilderStore | null>(null);
export const BuilderStoreProvider = StoreContext.Provider;

export function useBuilderStore(): BuilderStore {
  const store = React.useContext(StoreContext);
  if (!store) throw new Error('useBuilderStore outside the builder');
  return store;
}

/** A slice of the builder state; the component re-renders only when the slice changes (keep selectors returning stored values or primitives). */
export function useBuilder<T>(selector: (state: BuilderState) => T): T {
  const store = useBuilderStore();
  const get = () => selector(store.getState());
  return React.useSyncExternalStore(store.subscribe, get, get);
}

export type Apply = (change: Change, coalesce?: string) => void;

/** Runs an edit once (a refused one is reported, not applied) and records it: one undo step, or merged by `coalesce`. Stable. */
export function useApply(): Apply {
  const store = useBuilderStore();
  const { toggleNotification } = useNotification();
  const notify = React.useRef(toggleNotification);
  notify.current = toggleNotification;
  return React.useCallback(
    (change, coalesce) => {
      let result: ReturnType<Change>;
      try {
        result = change(store.getState().definition);
      } catch (failure) {
        notify.current({ type: 'warning', message: failure instanceof BuilderError ? failure.message : (failure as Error).message });
        return;
      }
      store.dispatch({ type: 'apply', change: () => result, coalesce });
    },
    [store],
  );
}

/* -------------------------------------------------------------------------------------------------
 * Editing context: the language texts are edited in, read-only for users who may not manage forms.
 * -----------------------------------------------------------------------------------------------*/
export interface EditorContextValue {
  locale: string;
  disabled: boolean;
}

const EditorContext = React.createContext<EditorContextValue>({ locale: 'en', disabled: true });
export const EditorProvider = EditorContext.Provider;
export const useEditor = () => React.useContext(EditorContext);

/* -------------------------------------------------------------------------------------------------
 * The definition check, run once editing pauses (not on every keystroke).
 * -----------------------------------------------------------------------------------------------*/
export const CHECK_MS = 300;

export interface CheckState {
  report: DefinitionReport;
  marks: Marks;
}

const CheckContext = React.createContext<CheckState | null>(null);

const check = (definition: FormDefinition, locale: string, serverPointers: string[]): CheckState => {
  const report = validateDefinition(definition);
  return { report, marks: computeMarks(definition, [...report.errors.map((issue) => issue.pointer), ...serverPointers], locale) };
};

/**
 * Checks the definition `CHECK_MS` after the last change and shares the
 * result. Only this provider's consumers re-render, once per pause.
 */
export function CheckProvider({ locale, serverPointers, children }: { locale: string; serverPointers: string[]; children: React.ReactNode }) {
  const store = useBuilderStore();
  const [state, setState] = React.useState(() => check(store.getState().definition, locale, serverPointers));
  const mounted = React.useRef(false);
  React.useEffect(() => {
    let checked = store.getState().definition;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The first check ran in useState; a new language or server errors check again now.
    if (mounted.current) setState(check(checked, locale, serverPointers));
    mounted.current = true;
    const unsubscribe = store.subscribe(() => {
      const definition = store.getState().definition;
      if (definition === checked) return;
      checked = definition;
      clearTimeout(timer);
      timer = setTimeout(() => setState(check(definition, locale, serverPointers)), CHECK_MS);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [store, locale, serverPointers]);
  return <CheckContext.Provider value={state}>{children}</CheckContext.Provider>;
}

export function useCheck(): CheckState {
  const value = React.useContext(CheckContext);
  if (!value) throw new Error('useCheck outside CheckProvider');
  return value;
}
