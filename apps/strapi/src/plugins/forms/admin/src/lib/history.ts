/**
 * The builder's state: the definition being edited with undo / redo, the
 * selection, and what was last saved. A reducer of plain data (no React),
 * so the visual builder, the JSON tab and the tests drive it the same way.
 *
 * Every change goes through `apply` with a pure function of the definition
 * (the @cms/forms builder helpers). Typing in one text box is one undo step:
 * changes with the same `coalesce` key within COALESCE_MS replace the last
 * step instead of adding one.
 */
import type { ElementPath, FormDefinition } from '@cms/forms';
import { elementAt, listFields } from '@cms/forms';

export const HISTORY_LIMIT = 100;
export const COALESCE_MS = 1000;

export type Selection = { kind: 'field'; path: string } | { kind: 'element'; path: ElementPath } | null;

export interface BuilderState {
  definition: FormDefinition;
  past: FormDefinition[];
  future: FormDefinition[];
  selection: Selection;
  /** Key and time of the last change (coalescing). */
  last?: { key: string; at: number };
  /** Bumped on every change of the definition (autosave, JSON tab). */
  revision: number;
  /** The revision last saved to the server. */
  savedRevision: number;
}

export type Change = (definition: FormDefinition) => FormDefinition | { definition: FormDefinition; select?: Selection };

export type Action =
  | { type: 'apply'; change: Change; coalesce?: string; at?: number; select?: Selection }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'select'; selection: Selection }
  /** A definition from the server (first load, conflict resolved by reloading): history starts again. */
  | { type: 'load'; definition: FormDefinition }
  /** The JSON tab's text, parsed: an undoable change like any other. */
  | { type: 'replace'; definition: FormDefinition; coalesce?: string; at?: number }
  | { type: 'saved'; revision: number };

export const initialState = (definition: FormDefinition): BuilderState => ({ definition, past: [], future: [], selection: null, revision: 0, savedRevision: 0 });

/** The selection if it still points at something in this definition, else null. */
export function validSelection(definition: FormDefinition, selection: Selection): Selection {
  if (!selection) return null;
  if (selection.kind === 'field') return listFields(definition).some((field) => field.path === selection.path) ? selection : null;
  return selection.path.length === 0 || elementAt(definition.uischema, selection.path) ? selection : null;
}

function commit(state: BuilderState, definition: FormDefinition, coalesce: string | undefined, at: number, selection: Selection | undefined): BuilderState {
  if (definition === state.definition) return selection === undefined ? state : { ...state, selection };
  const merge = Boolean(coalesce && state.last && state.last.key === coalesce && at - state.last.at < COALESCE_MS && state.past.length);
  const past = merge ? state.past : [...state.past, state.definition].slice(-HISTORY_LIMIT);
  return {
    ...state,
    definition,
    past,
    future: [],
    selection: validSelection(definition, selection === undefined ? state.selection : selection),
    last: coalesce ? { key: coalesce, at } : undefined,
    revision: state.revision + 1,
  };
}

export function reducer(state: BuilderState, action: Action): BuilderState {
  switch (action.type) {
    case 'apply': {
      const result = action.change(state.definition);
      // A helper returns a definition, or `{ definition, select }` (a FormDefinition always has `schema`).
      const { definition, select } = 'schema' in result ? { definition: result, select: undefined } : result;
      return commit(state, definition, action.coalesce, action.at ?? Date.now(), select !== undefined ? select : action.select);
    }
    case 'replace':
      return commit(state, action.definition, action.coalesce, action.at ?? Date.now(), undefined);
    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        ...state,
        definition: previous,
        past: state.past.slice(0, -1),
        future: [state.definition, ...state.future],
        selection: validSelection(previous, state.selection),
        last: undefined,
        revision: state.revision + 1,
      };
    }
    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return {
        ...state,
        definition: next,
        past: [...state.past, state.definition],
        future: state.future.slice(1),
        selection: validSelection(next, state.selection),
        last: undefined,
        revision: state.revision + 1,
      };
    }
    case 'select':
      return { ...state, selection: validSelection(state.definition, action.selection) };
    case 'load':
      return { ...initialState(action.definition), selection: validSelection(action.definition, state.selection), revision: state.revision + 1, savedRevision: state.revision + 1 };
    case 'saved':
      return { ...state, savedRevision: Math.max(state.savedRevision, action.revision) };
    default:
      return state;
  }
}

export const canUndo = (state: BuilderState) => state.past.length > 0;
export const canRedo = (state: BuilderState) => state.future.length > 0;
export const isDirty = (state: BuilderState) => state.revision !== state.savedRevision;
