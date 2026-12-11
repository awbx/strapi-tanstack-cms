/**
 * The builder's canvas as a flat list of rows (what is dragged and where
 * it drops), and the editing commands the canvas, the palette and the
 * keyboard run. Everything goes through the @cms/forms builder helpers, so
 * the schema and the UI schema stay in step.
 *
 * Drop rule: dropping on a row puts the element before it (after it when
 * dragging down); every container (section, step, repeatable group, the
 * form) ends with an "end" row that puts it last inside; dropping a field on
 * a step's header puts it first in that step.
 */
import {
  addElement,
  addField,
  addStep,
  BuilderError,
  deleteField,
  elementAt,
  fieldSchema,
  fieldTypeOf,
  isValidFieldName,
  listFields,
  moveElement,
  removeElement,
  removeStep,
  scopeToPath,
  structureTypeOf,
  updateFieldSchema,
  type ControlElement,
  type ElementPath,
  type FormDefinition,
  type UISchemaElement,
} from '@cms/forms';

import type { Selection } from './history.ts';
import { isDataField, labelFor, type PaletteType } from './palette.ts';

export type RowKind = 'control' | 'label' | 'section' | 'step' | 'repeater' | 'end';

export interface Row {
  id: string;
  kind: RowKind;
  /** Element path (end rows: the container's path). */
  path: ElementPath;
  parentPath: ElementPath;
  index: number;
  depth: number;
  type: PaletteType;
  element?: UISchemaElement;
  /** Controls: the data path (`email`, `attendees.name`). */
  fieldPath?: string;
  /** End rows: how many elements the container holds. */
  childCount?: number;
}

const key = (path: ElementPath) => path.join('/');
export const rowId = (path: ElementPath) => `el:${key(path)}`;
export const endId = (container: ElementPath) => `end:${key(container)}`;
export const samePath = (a: ElementPath, b: ElementPath) => a.length === b.length && a.every((segment, index) => segment === b[index]);

/** The rows of the canvas, in display order. */
export function flatten(definition: FormDefinition): Row[] {
  const rows: Row[] = [];
  const visit = (elements: UISchemaElement[], owner: ElementPath, depth: number, repeater: string[]) => {
    elements.forEach((element, index) => {
      const path = [...owner, index];
      const base = { id: rowId(path), path, parentPath: owner, index, depth, element };
      if (element.type === 'Control') {
        const own = scopeToPath((element as ControlElement).scope) ?? [];
        const fieldPath = [...repeater, ...own].join('.');
        let type: PaletteType = 'shortText';
        try {
          type = fieldTypeOf(fieldSchema(definition, fieldPath)) ?? 'shortText';
        } catch {
          // A Control without its property: shown as text, flagged by the definition check.
        }
        const detail = (element.options as { detail?: { elements?: UISchemaElement[] } } | undefined)?.detail;
        if (type === 'repeater' && detail && Array.isArray(detail.elements)) {
          rows.push({ ...base, kind: 'repeater', type, fieldPath });
          const inner = [...path, 'detail'] as ElementPath;
          visit(detail.elements, inner, depth + 1, [...repeater, ...own]);
          rows.push({ id: endId(inner), kind: 'end', path: inner, parentPath: inner, index: detail.elements.length, depth: depth + 1, type: 'repeater', childCount: detail.elements.length });
        } else {
          rows.push({ ...base, kind: 'control', type, fieldPath });
        }
        return;
      }
      const structure = structureTypeOf(element) ?? 'paragraph';
      if (element.type === 'Group' || element.type === 'Category' || element.type === 'VerticalLayout' || element.type === 'HorizontalLayout') {
        const children = (element as { elements?: UISchemaElement[] }).elements ?? [];
        rows.push({ ...base, kind: element.type === 'Category' ? 'step' : 'section', type: element.type === 'Category' ? 'step' : 'section' });
        visit(children, path, depth + 1, repeater);
        rows.push({ id: endId(path), kind: 'end', path, parentPath: path, index: children.length, depth: depth + 1, type: element.type === 'Category' ? 'step' : 'section', childCount: children.length });
        return;
      }
      rows.push({ ...base, kind: 'label', type: structure });
    });
  };
  const root = definition.uischema as { elements?: UISchemaElement[] };
  const elements = Array.isArray(root.elements) ? root.elements : [];
  visit(elements, [], 0, []);
  if (definition.uischema.type !== 'Categorization') {
    rows.push({ id: endId([]), kind: 'end', path: [], parentPath: [], index: elements.length, depth: 0, type: 'section', childCount: elements.length });
  }
  return rows;
}

/** Fields without a Control (hidden fields): listed apart, not dragged. */
export const unplacedFields = (definition: FormDefinition) => listFields(definition).filter((field) => !field.control && !field.parent);

export interface Target {
  parent: ElementPath;
  index: number;
}

/**
 * Where a drop lands. `active` is the dragged row (moving) or a palette type
 * (adding); `downward` whether the pointer moved down the list.
 */
export function dropTarget(rows: Row[], active: Row | PaletteType, overId: string): Target | null {
  const over = rows.find((row) => row.id === overId);
  if (!over) return null;
  const moving = typeof active === 'object' ? active : null;
  const isStep = moving ? moving.kind === 'step' : active === 'step';
  if (moving && moving.id === over.id) return null;
  let target: Target;
  if (isStep) {
    // Steps only go among the steps.
    if (over.kind !== 'step') return null;
    // Same index either way: moving down, it lands after the step it was dropped on.
    target = { parent: [], index: over.index };
  } else if (over.kind === 'end') {
    target = { parent: over.path, index: over.childCount ?? 0 };
  } else if (over.kind === 'step') {
    target = { parent: over.path, index: 0 };
  } else {
    const order = rows.indexOf(over);
    const downward = moving ? rows.indexOf(moving) < order : false;
    target = { parent: over.parentPath, index: over.index + (downward ? 1 : 0) };
  }
  // moveElement's index counts once the element left its place.
  if (moving && !isStep && samePath(moving.parentPath, target.parent) && moving.index < target.index) target.index -= 1;
  if (moving && samePath(moving.parentPath, target.parent) && moving.index === target.index) return null;
  return target;
}

export interface Edit {
  definition: FormDefinition;
  select?: Selection;
}

/** The element path of a selection (a field's Control). */
export function selectedPath(definition: FormDefinition, selection: Selection): ElementPath | undefined {
  if (!selection) return undefined;
  if (selection.kind === 'element') return selection.path;
  return listFields(definition).find((field) => field.path === selection.path)?.elementPath;
}

/** Where a palette click adds: after the selection (inside it when it is a container), else at the end. */
export function defaultTarget(definition: FormDefinition, selection: Selection): Target | undefined {
  const path = selectedPath(definition, selection);
  if (!path || path.length === 0) return undefined;
  const element = elementAt(definition.uischema, path);
  if (!element) return undefined;
  const detail = element.type === 'Control' && (element.options as { detail?: unknown } | undefined)?.detail;
  if (element.type === 'Group' || element.type === 'Category') return { parent: path, index: ((element as { elements: unknown[] }).elements ?? []).length };
  if (detail) return { parent: [...path, 'detail'], index: ((detail as { elements?: unknown[] }).elements ?? []).length };
  const index = path[path.length - 1];
  return typeof index === 'number' ? { parent: path.slice(0, -1), index: index + 1 } : undefined;
}

/** Adds a palette item at a place (or the default place). */
export function addFromPalette(definition: FormDefinition, type: PaletteType, target?: Target): Edit {
  const label = labelFor(type, definition.locales);
  if (type === 'step') {
    const steps = definition.uischema.type === 'Categorization' ? definition.uischema.elements.length : 1;
    const stepLabel = Object.fromEntries(definition.locales.map((locale) => [locale, `${locale.startsWith('fr') ? 'Étape' : 'Step'} ${steps + 1}`]));
    const index = target && target.parent.length === 0 ? target.index : undefined;
    const result = addStep(definition, { label: stepLabel, index });
    return { definition: result.definition, select: { kind: 'element', path: result.elementPath } };
  }
  if (isDataField(type)) {
    const result = addField(definition, type, { label, ...(target ? { parent: target.parent, index: target.index } : {}) });
    return { definition: result.definition, select: { kind: 'field', path: result.path } };
  }
  const text = type === 'heading' || type === 'paragraph' || type === 'section' ? label : undefined;
  const result = addElement(definition, type, { text, ...(target ? { parent: target.parent, index: target.index } : {}) });
  return { definition: result.definition, select: { kind: 'element', path: result.elementPath } };
}

/** Moves a row to a target, keeping it selected. */
export function moveRow(definition: FormDefinition, row: Row, target: Target): Edit {
  const result = moveElement(definition, row.path, target);
  return { definition: result.definition, select: row.fieldPath ? { kind: 'field', path: selectedFieldAfterMove(result.definition, row, result.elementPath) } : { kind: 'element', path: result.elementPath } };
}

/** A field moved into or out of a repeatable group changes path (`name` ↔ `attendees.name`). */
function selectedFieldAfterMove(definition: FormDefinition, row: Row, path: ElementPath): string {
  return listFields(definition).find((field) => field.elementPath && samePath(field.elementPath, path))?.path ?? row.fieldPath!;
}

/** Moves an element one place up or down among its siblings (the keyboard alternative to dragging). */
export function moveBy(definition: FormDefinition, path: ElementPath, delta: -1 | 1): Edit | null {
  const index = path[path.length - 1];
  if (typeof index !== 'number') return null;
  const parent = path.slice(0, -1);
  const owner = parent.length ? elementAt(definition.uischema, parent) : definition.uischema;
  const count = (owner as { elements?: unknown[] } | undefined)?.elements?.length ?? 0;
  const next = index + delta;
  if (next < 0 || next >= count) return null;
  const result = moveElement(definition, path, { parent, index: next });
  const field = listFields(result.definition).find((candidate) => candidate.elementPath && samePath(candidate.elementPath, result.elementPath));
  return { definition: result.definition, select: field ? { kind: 'field', path: field.path } : { kind: 'element', path: result.elementPath } };
}

/** Removes the selection: a field (with the rules and skip logic that test it), a step (its content moves to the previous one) or an element. */
export function removeSelection(definition: FormDefinition, selection: Selection): Edit {
  if (!selection) return { definition };
  if (selection.kind === 'field') return { definition: deleteField(definition, selection.path, { removeReferences: true }).definition, select: null };
  const element = elementAt(definition.uischema, selection.path);
  if (element?.type === 'Category' && selection.path.length === 1) return { definition: removeStep(definition, selection.path[0] as number), select: null };
  return { definition: removeElement(definition, selection.path).definition, select: null };
}

/** A copy of a field right after it: same schema, a free name (`email` → `email2`), same Control options. */
export function duplicateField(definition: FormDefinition, fieldPath: string): Edit {
  const field = listFields(definition).find((candidate) => candidate.path === fieldPath);
  if (!field) throw new BuilderError(`No field "${fieldPath}"`);
  if (field.type === 'repeater') throw new BuilderError('Repeatable groups are not duplicated: add a new one');
  const parentPath = field.elementPath ? field.elementPath.slice(0, -1) : undefined;
  const index = field.elementPath ? (field.elementPath[field.elementPath.length - 1] as number) + 1 : undefined;
  const taken = new Set(listFields(definition).filter((candidate) => candidate.parent === field.parent).map((candidate) => candidate.name));
  let name = field.name;
  for (let n = 2; taken.has(name) || !isValidFieldName(name); n += 1) name = `${field.name.replace(/\d+$/, '')}${n}`.slice(0, 64);
  const added = addField(definition, field.type, { name, label: field.schema.title, ...(parentPath ? { parent: parentPath, index } : {}), required: field.required });
  const copy = structuredClone(field.schema) as Record<string, unknown>;
  let next = updateFieldSchema(added.definition, added.path, copy);
  if (field.control && added.elementPath) {
    const control = elementAt(next.uischema, added.elementPath) as ControlElement | undefined;
    if (control) {
      next = structuredClone(next);
      const target = elementAt(next.uischema, added.elementPath) as ControlElement;
      if (field.control.options) target.options = structuredClone(field.control.options);
      if (field.control['x-cms']) target['x-cms'] = structuredClone(field.control['x-cms']);
      if (field.control.rule) target.rule = structuredClone(field.control.rule);
    }
  }
  return { definition: next, select: { kind: 'field', path: added.path } };
}
