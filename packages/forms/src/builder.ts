/**
 * Editing a definition (SPEC.md §10): what the visual builder calls. Every
 * function is pure: it returns a new definition (the input is not changed)
 * and keeps the schema and the UI schema in step: a field added, moved,
 * renamed or deleted is changed in both, with `required`, the property
 * order (the layout's order), conditions, formulas and piped texts.
 *
 * Positions in the layout are `ElementPath`s (types.ts). An insertion
 * index is the position in the target's `elements` once the moved element
 * has been taken out (like `arrayMove`).
 */
import { renameInFormula } from './expression.ts';
import { createField, ensureDefs, fieldTypeOf, isValidFieldName, matrixSchema, optionsToOneOf, choiceOptions, type FieldOptions } from './fields.ts';
import { setTranslation, translate, walkTexts, type TextPath } from './i18n.ts';
import type {
  CategoryElement,
  ChoiceOption,
  Condition,
  ControlElement,
  DataFieldType,
  ElementPath,
  FormDefinition,
  JsonSchema,
  LabelElement,
  LayoutElement,
  Rule,
  StructureType,
  Translatable,
  UISchemaElement,
} from './types.ts';
import { FORMAT_VERSION } from './types.ts';
import { childrenOf, elementAt, fieldsContainer, isObject, listFields, pathToScope, scopeToPath, walkUi } from './walk.ts';

export class BuilderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BuilderError';
  }
}

const clone = <T>(value: T): T => structuredClone(value);

/** A new, empty form. */
export function createDefinition(options: { locales?: string[]; defaultLocale?: string } = {}): FormDefinition {
  const locales = options.locales?.length ? options.locales : ['en'];
  const defaultLocale = options.defaultLocale && locales.includes(options.defaultLocale) ? options.defaultLocale : locales[0];
  return {
    version: FORMAT_VERSION,
    defaultLocale,
    locales: [defaultLocale, ...locales.filter((locale) => locale !== defaultLocale)],
    schema: { type: 'object', properties: {}, required: [] },
    uischema: { type: 'VerticalLayout', elements: [] },
  };
}

// ─── Positions ───────────────────────────────────────────────────────────────

/** The data path of the repeater an element path is inside (through `detail` segments), or undefined at the root. */
export function repeaterAt(uischema: UISchemaElement, path: ElementPath): string[] | undefined {
  let repeater: string[] | undefined;
  let current: UISchemaElement | undefined = uischema;
  for (const segment of path) {
    if (!current) break;
    if (segment === 'detail' && current.type === 'Control') repeater = [...(repeater ?? []), ...(scopeToPath(current.scope) ?? [])];
    current = elementAt(current, [segment]);
  }
  return repeater;
}

/** The element whose `elements` a new child goes into: a layout, a step, or a repeater Control's detail. */
function containerElement(uischema: UISchemaElement, path: ElementPath): { element: { elements: UISchemaElement[] }; path: ElementPath } {
  let target = elementAt(uischema, path);
  let at = path;
  if (target?.type === 'Control' && isObject(target.options) && isObject(target.options.detail)) {
    at = [...path, 'detail'];
    target = elementAt(uischema, at);
  }
  if (!target || !Array.isArray((target as { elements?: unknown }).elements)) throw new BuilderError('Fields go into the form, a step, a section or a repeater');
  return { element: target as { elements: UISchemaElement[] }, path: at };
}

/** Where new elements go by default: the root, or the last step of a multi-step form. */
function defaultParent(definition: FormDefinition): ElementPath {
  if (definition.uischema.type === 'Categorization') return [Math.max(0, definition.uischema.elements.length - 1)];
  return [];
}

function splitPath(path: ElementPath): { parent: ElementPath; index: number } {
  const index = path[path.length - 1];
  if (typeof index !== 'number') throw new BuilderError('Not an element position');
  return { parent: path.slice(0, -1), index };
}

// ─── Names ───────────────────────────────────────────────────────────────────

/** A field name from a label: `"Your e-mail address"` → `yourEMailAddress`. */
export function nameFromLabel(label: string): string {
  const words = label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 6);
  const name = words.map((word, index) => (index === 0 ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1).toLowerCase())).join('');
  const safe = /^[A-Za-z]/.test(name) ? name : `field${name}`;
  return safe.slice(0, 40);
}

function uniqueName(base: string, taken: Set<string>): string {
  const start = isValidFieldName(base) ? base : 'field';
  if (!taken.has(start)) return start;
  for (let i = 2; ; i += 1) if (!taken.has(`${start}${i}`)) return `${start}${i}`;
}

// ─── Schema order ────────────────────────────────────────────────────────────

/** Puts the root's and repeaters' properties in the order the layout shows them. */
function syncPropertyOrder(definition: FormDefinition) {
  const order = listFields(definition).map((field) => field.path);
  const reorder = (container: JsonSchema | undefined, prefix: string) => {
    if (!container?.properties) return;
    const names = Object.keys(container.properties);
    const rank = (name: string) => {
      const index = order.indexOf(prefix ? `${prefix}.${name}` : name);
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    const sorted = names.map((name, index) => ({ name, index })).sort((a, b) => rank(a.name) - rank(b.name) || a.index - b.index);
    container.properties = Object.fromEntries(sorted.map(({ name }) => [name, container.properties![name]]));
    for (const name of Object.keys(container.properties)) {
      const child = container.properties[name];
      if (fieldTypeOf(child) === 'repeater') reorder(child.items, prefix ? `${prefix}.${name}` : name);
    }
  };
  reorder(definition.schema, '');
}

function containerFor(definition: FormDefinition, repeater: string[] | undefined): JsonSchema {
  const container = fieldsContainer(definition.schema, repeater);
  if (!container) throw new BuilderError('No such repeater');
  container.properties ??= {};
  return container;
}

/** The container and name of a field path (`email`, `attendees.email`). */
function locateField(definition: FormDefinition, fieldPath: string): { container: JsonSchema; name: string; repeater?: string[] } {
  const parts = fieldPath.split('.');
  const name = parts.pop()!;
  const repeater = parts.length ? parts : undefined;
  const container = fieldsContainer(definition.schema, repeater);
  if (!container?.properties || !Object.prototype.hasOwnProperty.call(container.properties, name)) throw new BuilderError(`No field "${fieldPath}"`);
  return { container, name, repeater };
}

// ─── Fields ──────────────────────────────────────────────────────────────────

export interface AddFieldOptions extends FieldOptions {
  /** The field name (answers' key). Default: from the label, made unique. */
  name?: string;
  /** Where: a layout, step, section or repeater (its Control). Default: the end of the form (or of its last step). */
  parent?: ElementPath;
  /** Position in the parent. Default: last. */
  index?: number;
}

export interface AddResult {
  definition: FormDefinition;
  /** Field path: `email`, or `attendees.email` inside a repeater. */
  path: string;
  name: string;
  /** Where its Control is (none for hidden fields). */
  elementPath?: ElementPath;
}

/** Adds a field: its schema property (and `required`) and a Control at the given place. */
export function addField(definition: FormDefinition, type: DataFieldType, options: AddFieldOptions = {}): AddResult {
  const next = clone(definition);
  const { element: parent, path: parentPath } = containerElement(next.uischema, options.parent ?? defaultParent(next));
  const repeater = repeaterAt(next.uischema, parentPath);
  const container = containerFor(next, repeater);
  const taken = new Set(Object.keys(container.properties ?? {}));
  const labelText = options.label === undefined ? '' : translate(options.label, next.defaultLocale, next.defaultLocale);
  const name = options.name ?? uniqueName(nameFromLabel(labelText || type), taken);
  if (!isValidFieldName(name)) throw new BuilderError(`"${name}" is not a valid field name`);
  if (taken.has(name)) throw new BuilderError(`A field is already named "${name}"`);
  if (type === 'repeater' && repeater) throw new BuilderError('A repeater cannot hold another repeater');

  const created = createField(type, options);
  container.properties![name] = created.schema;
  if (options.required) container.required = [...(container.required ?? []).filter((item) => item !== name), name];
  next.schema = ensureDefs(next.schema);

  let elementPath: ElementPath | undefined;
  if (!created.noControl) {
    const control: ControlElement = {
      type: 'Control',
      scope: pathToScope([name]),
      ...(created.uiOptions ? { options: created.uiOptions } : {}),
      ...(created.uiExtension ? { 'x-cms': created.uiExtension } : {}),
    };
    const index = Math.min(options.index ?? parent.elements.length, parent.elements.length);
    parent.elements.splice(index, 0, control);
    elementPath = [...parentPath, index];
  }
  syncPropertyOrder(next);
  return { definition: next, path: [...(repeater ?? []), name].join('.'), name, elementPath };
}

export interface ElementOptions {
  parent?: ElementPath;
  index?: number;
  /** heading / paragraph text, section legend, step label. */
  text?: Translatable;
  /** heading level, 2–4. */
  level?: number;
  /** image */
  src?: string;
  alt?: Translatable;
  /** Stable id (steps: skip logic targets). */
  id?: string;
}

/** Adds a structure element: heading, paragraph, image, divider, captcha, section (a Group) or step. */
export function addElement(definition: FormDefinition, type: StructureType, options: ElementOptions = {}): { definition: FormDefinition; elementPath: ElementPath } {
  if (type === 'step') return addStep(definition, { label: options.text, id: options.id, index: options.index });
  const next = clone(definition);
  const { element: parent, path: parentPath } = containerElement(next.uischema, options.parent ?? defaultParent(next));
  let element: UISchemaElement;
  if (type === 'section') {
    element = { type: 'Group', label: options.text ?? '', elements: [], ...(options.id ? { 'x-cms': { id: options.id } } : {}) } as LayoutElement;
  } else {
    const ext: Record<string, unknown> = { widget: type };
    if (options.id) ext.id = options.id;
    if (type === 'heading') ext.level = options.level ?? 2;
    if (type === 'image') {
      ext.src = options.src ?? '';
      if (options.alt !== undefined) ext.alt = options.alt;
    }
    element = { type: 'Label', ...(type === 'heading' || type === 'paragraph' ? { text: options.text ?? '' } : {}), 'x-cms': ext } as LabelElement;
  }
  const index = Math.min(options.index ?? parent.elements.length, parent.elements.length);
  parent.elements.splice(index, 0, element);
  return { definition: next, elementPath: [...parentPath, index] };
}

/**
 * Adds a step. A one-page form becomes a multi-step one: its elements go
 * into a first step ("Step 1" in each locale), the new step comes after
 * it; an empty form just gets the new step.
 */
export function addStep(definition: FormDefinition, options: { label?: Translatable; id?: string; index?: number } = {}): { definition: FormDefinition; elementPath: ElementPath } {
  const next = clone(definition);
  const ids = new Set<string>();
  if (next.uischema.type === 'Categorization') next.uischema.elements.forEach((step) => step['x-cms']?.id && ids.add(step['x-cms'].id));
  const newId = (base: string) => uniqueName(base, ids);
  const make = (label: Translatable | undefined, elements: UISchemaElement[], id?: string): CategoryElement => {
    const stepId = id ?? newId('step');
    ids.add(stepId);
    return { type: 'Category', label: label ?? '', elements, 'x-cms': { id: stepId } };
  };
  if (next.uischema.type !== 'Categorization') {
    const existing = Array.isArray((next.uischema as LayoutElement).elements) ? (next.uischema as LayoutElement).elements : [next.uischema];
    const label = Object.fromEntries(next.locales.map((locale) => [locale, locale.startsWith('fr') ? 'Étape 1' : 'Step 1']));
    next.uischema = { type: 'Categorization', elements: existing.length ? [make(label, existing)] : [] };
  }
  const steps = next.uischema.elements;
  if (options.id && ids.has(options.id)) throw new BuilderError(`A step already has the id "${options.id}"`);
  const step = make(options.label, [], options.id);
  const index = Math.min(options.index ?? steps.length, steps.length);
  steps.splice(index, 0, step);
  return { definition: next, elementPath: [index] };
}

/**
 * Removes a step; its elements move to the previous step (the next one for
 * the first). With one step left the form is a one-page form again.
 * Skip rules that pointed to it are dropped.
 */
export function removeStep(definition: FormDefinition, index: number): FormDefinition {
  const next = clone(definition);
  if (next.uischema.type !== 'Categorization') throw new BuilderError('This form has no steps');
  const steps = next.uischema.elements;
  const removed = steps[index];
  if (!removed) throw new BuilderError(`No step ${index}`);
  steps.splice(index, 1);
  const into = steps[Math.max(0, index - 1)];
  if (into) {
    if (index === 0) into.elements.unshift(...removed.elements);
    else into.elements.push(...removed.elements);
  }
  const removedId = removed['x-cms']?.id;
  for (const step of steps) {
    if (removedId && step['x-cms']?.next) step['x-cms'].next = step['x-cms'].next.filter((jump) => jump.goto !== removedId);
  }
  if (steps.length <= 1) next.uischema = { type: 'VerticalLayout', elements: steps[0]?.elements ?? removed.elements };
  return next;
}

/** Control elements (and their data paths) inside an element, itself included. */
function controlsIn(uischema: UISchemaElement, path: ElementPath): string[] {
  const base = repeaterAt(uischema, path);
  const element = elementAt(uischema, path);
  if (!element) return [];
  const found: string[] = [];
  walkUi(element, (child, context) => {
    if (child.type !== 'Control') return;
    const own = scopeToPath(child.scope);
    if (own) found.push([...(base ?? []), ...(context.repeater ?? []), ...own].join('.'));
    // Fields inside a repeater go with it.
    return false;
  });
  return found;
}

/**
 * Moves an element (a field's Control, a section, a heading…). A field
 * moved into or out of a repeater moves between the root's properties and
 * the repeater's item properties.
 */
export function moveElement(definition: FormDefinition, from: ElementPath, to: { parent: ElementPath; index: number }): { definition: FormDefinition; elementPath: ElementPath } {
  const next = clone(definition);
  const { parent: fromParentPath, index: fromIndex } = splitPath(from);
  const element = elementAt(next.uischema, from);
  if (!element) throw new BuilderError('Nothing to move there');
  const isInside = to.parent.length >= from.length && from.every((segment, index) => to.parent[index] === segment);
  if (isInside) throw new BuilderError('An element cannot move into itself');
  const target = containerElement(next.uischema, to.parent);
  const targetIsSteps = (target.element as UISchemaElement).type === 'Categorization';
  if (targetIsSteps !== (element.type === 'Category')) throw new BuilderError(element.type === 'Category' ? 'Steps stay among the steps' : 'Only steps go there');

  const fromRepeater = repeaterAt(next.uischema, fromParentPath)?.join('.') ?? '';
  const toRepeater = repeaterAt(next.uischema, target.path)?.join('.') ?? '';
  const movedFields = controlsIn(next.uischema, from);
  if (fromRepeater !== toRepeater) {
    const source = containerFor(next, fromRepeater ? fromRepeater.split('.') : undefined);
    const destination = containerFor(next, toRepeater ? toRepeater.split('.') : undefined);
    for (const fieldPath of movedFields) {
      const name = fieldPath.split('.').pop()!;
      if (toRepeater && fieldTypeOf(source.properties?.[name]) === 'repeater') throw new BuilderError('A repeater cannot hold another repeater');
      if (destination.properties?.[name]) throw new BuilderError(`A field is already named "${name}" there`);
    }
    for (const fieldPath of movedFields) {
      const name = fieldPath.split('.').pop()!;
      destination.properties![name] = source.properties![name];
      delete source.properties![name];
      if ((source.required ?? []).includes(name)) {
        source.required = source.required!.filter((item) => item !== name);
        destination.required = [...(destination.required ?? []), name];
      }
    }
  }

  const fromParent = containerElement(next.uischema, fromParentPath).element;
  const [moved] = fromParent.elements.splice(fromIndex, 1);
  const index = Math.max(0, Math.min(to.index, target.element.elements.length));
  target.element.elements.splice(index, 0, moved);
  syncPropertyOrder(next);
  // The target's path may have shifted when the element left an earlier sibling of one of its ancestors.
  let newPath: ElementPath = [];
  walkUi(next.uischema, (candidate, context) => {
    if (candidate === moved) newPath = context.path;
  });
  return { definition: next, elementPath: newPath };
}

/** Removes an element; the fields it shows (and those inside it) are deleted unless shown elsewhere. */
export function removeElement(definition: FormDefinition, path: ElementPath): { definition: FormDefinition; removedFields: string[] } {
  const { parent, index } = splitPath(path);
  let next = clone(definition);
  const fields = controlsIn(next.uischema, path);
  containerElement(next.uischema, parent).element.elements.splice(index, 1);
  const stillShown = new Set(listFields(next).filter((field) => field.control).map((field) => field.path));
  const removedFields: string[] = [];
  for (const fieldPath of fields) {
    if (stillShown.has(fieldPath)) continue;
    try {
      next = deleteField(next, fieldPath).definition;
      removedFields.push(fieldPath);
    } catch {
      // Already gone with its repeater.
    }
  }
  return { definition: next, removedFields };
}

// ─── References ──────────────────────────────────────────────────────────────

export interface FieldReference {
  kind: 'rule' | 'requiredWhen' | 'next' | 'formula' | 'text';
  /** Where: the element (rule, requiredWhen, next), the calculated field (formula), the text path (text). */
  elementPath?: ElementPath;
  field?: string;
  textPath?: TextPath;
}

function conditionMentions(condition: Condition | undefined, fieldPath: string, repeater: string[] | undefined): boolean {
  if (!isObject(condition)) return false;
  const kind = (condition as { type?: string }).type;
  if (kind === 'AND' || kind === 'OR') return ((condition as { conditions?: Condition[] }).conditions ?? []).some((item) => conditionMentions(item, fieldPath, repeater));
  const own = scopeToPath((condition as { scope?: string }).scope);
  if (!own) return false;
  const full = [...(repeater ?? []), ...own].join('.');
  return full === fieldPath || full.startsWith(`${fieldPath}.`);
}

/** Where a field is used: conditions, required-when, skip logic, formulas, piped texts. */
export function findReferences(definition: FormDefinition, fieldPath: string): FieldReference[] {
  const references: FieldReference[] = [];
  walkUi(definition.uischema, (element, context) => {
    if (conditionMentions(element.rule?.condition, fieldPath, context.repeater)) references.push({ kind: 'rule', elementPath: context.path });
    if (conditionMentions(element['x-cms']?.requiredWhen, fieldPath, context.repeater)) references.push({ kind: 'requiredWhen', elementPath: context.path });
    for (const jump of element['x-cms']?.next ?? []) {
      if (conditionMentions(jump?.when, fieldPath, undefined)) {
        references.push({ kind: 'next', elementPath: context.path });
        break;
      }
    }
  });
  const segments = fieldPath.split('.');
  for (const field of listFields(definition)) {
    if (field.type !== 'calculated') continue;
    const formula = field.schema['x-cms']?.formula;
    if (typeof formula !== 'string') continue;
    // Root formulas use full paths; formulas inside the same repeater may use the item's names.
    const sameRepeater = field.parent && segments.length === 2 && segments[0] === field.parent;
    const candidates = [segments, ...(sameRepeater ? [segments.slice(1)] : [])];
    if (candidates.some((from) => renameInFormula(formula, from, '\u0000') !== formula)) references.push({ kind: 'formula', field: field.path });
  }
  walkTexts(definition, (textPath, text) => {
    const values = typeof text === 'string' ? [text] : Object.values(text);
    if (values.some((value) => pipeMentions(value, fieldPath))) references.push({ kind: 'text', textPath });
  });
  return references;
}

const pipeRegex = (fieldPath: string) => new RegExp(`(\\{\\{\\s*)${fieldPath.replace(/\./g, '\\.')}(?=[\\s.|}])`, 'g');
const pipeMentions = (text: string, fieldPath: string) => pipeRegex(fieldPath).test(text);

/** Deletes a field: property, `required`, Controls. `removeReferences` also drops the rules and skip logic that test it. */
export function deleteField(definition: FormDefinition, fieldPath: string, options: { removeReferences?: boolean } = {}): { definition: FormDefinition; references: FieldReference[] } {
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const references = findReferences(next, fieldPath);
  delete container.properties![name];
  if (container.required) container.required = container.required.filter((item) => item !== name);
  // Its Controls (deepest and last first, so paths stay valid while removing).
  const controls: ElementPath[] = [];
  walkUi(next.uischema, (element, context) => {
    if (element.type !== 'Control') return;
    const own = scopeToPath(element.scope);
    if (own && [...(context.repeater ?? []), ...own].join('.') === fieldPath) controls.push(context.path);
  });
  for (const path of controls.reverse()) {
    const { parent, index } = splitPath(path);
    containerElement(next.uischema, parent).element.elements.splice(index, 1);
  }
  if (options.removeReferences) {
    walkUi(next.uischema, (element, context) => {
      if (conditionMentions(element.rule?.condition, fieldPath, context.repeater)) delete element.rule;
      const ext = element['x-cms'];
      if (ext && conditionMentions(ext.requiredWhen, fieldPath, context.repeater)) delete ext.requiredWhen;
      if (ext?.next) ext.next = ext.next.filter((jump) => !conditionMentions(jump?.when, fieldPath, undefined));
    });
  }
  return { definition: next, references };
}

/** Renames a field everywhere: schema key (order kept), `required`, Controls, conditions, formulas and piped texts. */
export function renameField(definition: FormDefinition, fieldPath: string, newName: string): FormDefinition {
  if (!isValidFieldName(newName)) throw new BuilderError(`"${newName}" is not a valid field name`);
  const next = clone(definition);
  const { container, name, repeater } = locateField(next, fieldPath);
  if (name === newName) return next;
  if (container.properties![newName]) throw new BuilderError(`A field is already named "${newName}"`);
  container.properties = Object.fromEntries(Object.entries(container.properties!).map(([key, value]) => [key === name ? newName : key, value]));
  if (container.required) container.required = container.required.map((item) => (item === name ? newName : item));
  const newPath = [...(repeater ?? []), newName].join('.');

  const renameScope = (scope: string, context: string[] | undefined) => {
    const own = scopeToPath(scope);
    if (!own) return scope;
    const full = [...(context ?? []), ...own];
    const target = fieldPath.split('.');
    if (full.length < target.length || !target.every((segment, index) => full[index] === segment)) return scope;
    const offset = (context ?? []).length;
    const index = target.length - 1 - offset;
    if (index < 0) return scope;
    const renamed = [...own];
    renamed[index] = newName;
    return pathToScope(renamed);
  };
  const renameCondition = (condition: Condition | undefined, context: string[] | undefined) => {
    if (!isObject(condition)) return;
    const kind = (condition as { type?: string }).type;
    if (kind === 'AND' || kind === 'OR') {
      ((condition as { conditions?: Condition[] }).conditions ?? []).forEach((item) => renameCondition(item, context));
      return;
    }
    const scoped = condition as { scope?: string };
    if (typeof scoped.scope === 'string') scoped.scope = renameScope(scoped.scope, context);
  };
  walkUi(next.uischema, (element, context) => {
    if (element.type === 'Control') {
      // A repeater's own Control is in its parent's context; fields in its detail in the repeater's.
      const parentContext = context.repeater;
      element.scope = renameScope(element.scope, parentContext);
    }
    renameCondition(element.rule?.condition, context.repeater);
    renameCondition(element['x-cms']?.requiredWhen, context.repeater);
    for (const jump of element['x-cms']?.next ?? []) renameCondition(jump?.when, undefined);
  });
  // The walk renamed a repeater's Control before entering its detail, so the detail's context used the new name: fine, conditions inside only use item-relative scopes.

  const segments = fieldPath.split('.');
  const renameFormulas = (target: JsonSchema | undefined, parent?: string) => {
    for (const [key, child] of Object.entries(target?.properties ?? {})) {
      const formula = child['x-cms']?.formula;
      if (typeof formula === 'string') {
        let updated = renameInFormula(formula, segments, newName);
        if (parent && segments.length === 2 && segments[0] === parent) updated = renameInFormula(updated, segments.slice(1), newName);
        child['x-cms']!.formula = updated;
      }
      if (fieldTypeOf(child) === 'repeater') renameFormulas(child.items, key);
    }
  };
  renameFormulas(next.schema);
  walkTexts(next, (_path, text, set) => {
    const rename = (value: string) => value.replace(pipeRegex(fieldPath), `$1${newPath}`);
    if (typeof text === 'string') set(rename(text));
    else set(Object.fromEntries(Object.entries(text).map(([locale, value]) => [locale, rename(value)])));
  });
  return next;
}

// ─── Field properties ────────────────────────────────────────────────────────

/** The schema of a field (a copy). */
export function fieldSchema(definition: FormDefinition, fieldPath: string): JsonSchema {
  const { container, name } = locateField(definition, fieldPath);
  return clone(container.properties![name]);
}

/** Replaces keywords of a field's schema (`{ maxLength: 50 }`); `undefined` removes one. `x-cms` is merged. */
export function updateFieldSchema(definition: FormDefinition, fieldPath: string, patch: Partial<JsonSchema>): FormDefinition {
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const current = container.properties![name];
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'x-cms' && isObject(value)) {
      const merged = { ...(current['x-cms'] ?? {}), ...value };
      for (const [extKey, extValue] of Object.entries(merged)) if (extValue === undefined) delete merged[extKey];
      current['x-cms'] = merged;
    } else if (value === undefined) delete current[key];
    else current[key] = value;
  }
  next.schema = ensureDefs(next.schema);
  return next;
}

/** Required or not (a consent field's `const: true` follows). */
export function setRequired(definition: FormDefinition, fieldPath: string, required: boolean): FormDefinition {
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const list = (container.required ?? []).filter((item) => item !== name);
  container.required = required ? [...list, name] : list;
  const field = container.properties![name];
  if (fieldTypeOf(field) === 'consent') {
    if (required) field.const = true;
    else delete field.const;
  }
  if (fieldTypeOf(field) === 'matrix' && field.properties) {
    if (required) field.required = Object.keys(field.properties);
    else delete field.required;
  }
  return next;
}

/** Sets one locale of a field's text: `title` (label), `description`, or an `x-cms` text of the field or its Control (`placeholder`, `help`, `minLabel`…). */
export function setFieldText(definition: FormDefinition, fieldPath: string, key: string, locale: string, value: string): FormDefinition {
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const field = container.properties![name];
  if (key === 'title' || key === 'description') {
    field[key] = setTranslation(field[key] as Translatable | undefined, locale, value, next.defaultLocale);
    return next;
  }
  if (key === 'placeholder' || key === 'help') {
    walkUi(next.uischema, (element, context) => {
      if (element.type !== 'Control') return;
      const own = scopeToPath(element.scope);
      if (!own || [...(context.repeater ?? []), ...own].join('.') !== fieldPath) return;
      element['x-cms'] = { ...(element['x-cms'] ?? {}), [key]: setTranslation(element['x-cms']?.[key] as Translatable | undefined, locale, value, next.defaultLocale) };
    });
    return next;
  }
  const ext = (field['x-cms'] ??= {});
  ext[key] = setTranslation(ext[key] as Translatable | undefined, locale, value, next.defaultLocale);
  return next;
}

/** Replaces a choice field's options (labels translatable, values identical in every locale). */
export function setOptions(definition: FormDefinition, fieldPath: string, options: ChoiceOption[]): FormDefinition {
  const values = options.map((option) => option.value);
  if (values.some((value) => !value) || new Set(values).size !== values.length) throw new BuilderError('Option values must be unique and not empty');
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const field = container.properties![name];
  const oneOf = optionsToOneOf(options);
  const target = field.type === 'array' ? field.items! : field;
  if (Array.isArray(target.anyOf)) {
    const branch = target.anyOf.find((entry) => Array.isArray(entry.oneOf));
    if (branch) branch.oneOf = oneOf;
  } else {
    delete target.enum;
    target.oneOf = oneOf;
  }
  if (fieldTypeOf(field) === 'ranking') {
    field.minItems = options.length;
    field.maxItems = options.length;
  }
  return next;
}

/** The options of a choice field. */
export const getOptions = (definition: FormDefinition, fieldPath: string): ChoiceOption[] => choiceOptions(fieldSchema(definition, fieldPath));

/** Replaces a matrix's rows and columns (answers keep their row keys). */
export function setMatrix(definition: FormDefinition, fieldPath: string, rows: ChoiceOption[], columns: ChoiceOption[]): FormDefinition {
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const field = container.properties![name];
  const required = (container.required ?? []).includes(name);
  container.properties![name] = { ...matrixSchema(rows, columns, required, field['x-cms'] ?? { type: 'matrix' }), ...(field.title !== undefined ? { title: field.title } : {}), ...(field.description !== undefined ? { description: field.description } : {}) };
  return next;
}

/**
 * Changes a field's type: a new schema of that type keeping the label,
 * description, required and (for choices) options; the Control's options
 * follow. Answers already given to the old type stay in old submissions.
 */
export function changeFieldType(definition: FormDefinition, fieldPath: string, type: DataFieldType): FormDefinition {
  const next = clone(definition);
  const { container, name } = locateField(next, fieldPath);
  const old = container.properties![name];
  const required = (container.required ?? []).includes(name);
  const options = choiceOptions(old);
  const created = createField(type, { label: old.title, description: old.description, required, ...(options.length ? { options } : {}) });
  if (created.noControl) throw new BuilderError('Hidden fields are added, not converted to');
  if (type === 'repeater' && fieldPath.includes('.')) throw new BuilderError('A repeater cannot hold another repeater');
  container.properties![name] = created.schema;
  next.schema = ensureDefs(next.schema);
  walkUi(next.uischema, (element, context) => {
    if (element.type !== 'Control') return;
    const own = scopeToPath(element.scope);
    if (!own || [...(context.repeater ?? []), ...own].join('.') !== fieldPath) return;
    const keep = { placeholder: element['x-cms']?.placeholder, help: element['x-cms']?.help, requiredWhen: element['x-cms']?.requiredWhen };
    if (created.uiOptions) element.options = created.uiOptions;
    else delete element.options;
    const ext = Object.fromEntries(Object.entries({ ...(created.uiExtension ?? {}), ...keep }).filter(([, value]) => value !== undefined));
    if (Object.keys(ext).length) element['x-cms'] = ext;
    else delete element['x-cms'];
    return false;
  });
  return next;
}

// ─── Elements ────────────────────────────────────────────────────────────────

function updateElement(definition: FormDefinition, path: ElementPath, change: (element: UISchemaElement) => void): FormDefinition {
  const next = clone(definition);
  const element = path.length === 0 ? next.uischema : elementAt(next.uischema, path);
  if (!element) throw new BuilderError('No element there');
  change(element);
  return next;
}

/** Sets (or with undefined, removes) an element's show/hide/enable/disable rule. */
export const setRule = (definition: FormDefinition, path: ElementPath, rule: Rule | undefined) =>
  updateElement(definition, path, (element) => {
    if (rule) element.rule = rule;
    else delete element.rule;
  });

/** Sets (or removes) the condition under which a field's Control is required. */
export const setRequiredWhen = (definition: FormDefinition, path: ElementPath, condition: Condition | undefined) =>
  updateElement(definition, path, (element) => {
    if (element.type !== 'Control') throw new BuilderError('Only fields can be required');
    const ext = { ...(element['x-cms'] ?? {}) };
    if (condition) ext.requiredWhen = condition;
    else delete ext.requiredWhen;
    if (Object.keys(ext).length) element['x-cms'] = ext;
    else delete element['x-cms'];
  });

/** Sets a step's skip logic (`[]` removes it). Targets are step ids, or `"submit"`. */
export const setStepNext = (definition: FormDefinition, stepIndex: number, next: Array<{ when: Condition; goto: string }>) =>
  updateElement(definition, [stepIndex], (element) => {
    if (element.type !== 'Category') throw new BuilderError('Not a step');
    element['x-cms'] = { ...(element['x-cms'] ?? {}) };
    if (next.length) element['x-cms'].next = next;
    else delete element['x-cms'].next;
  });

/** Merges keys into an element's `x-cms` (`undefined` removes a key). */
export const updateElementExtension = (definition: FormDefinition, path: ElementPath, patch: Record<string, unknown>) =>
  updateElement(definition, path, (element) => {
    const ext: Record<string, unknown> = { ...(element['x-cms'] ?? {}), ...patch };
    for (const [key, value] of Object.entries(ext)) if (value === undefined) delete ext[key];
    element['x-cms'] = ext;
  });

/** Sets one locale of any text, by its path from `walkTexts` (`["uischema", "elements", 0, "text"]`). */
export function setText(definition: FormDefinition, textPath: TextPath, locale: string, value: string): FormDefinition {
  const next = clone(definition);
  let parent: unknown = next;
  for (const segment of textPath.slice(0, -1)) {
    parent = (parent as Record<string | number, unknown>)?.[segment];
    if (parent === undefined || parent === null) throw new BuilderError('No text there');
  }
  const key = textPath[textPath.length - 1];
  const holder = parent as Record<string | number, unknown>;
  holder[key] = setTranslation(holder[key] as Translatable | undefined, locale, value, next.defaultLocale);
  return next;
}

/** Changes the form's locales (texts in removed locales are kept, unused). */
export function setLocales(definition: FormDefinition, locales: string[], defaultLocale = definition.defaultLocale): FormDefinition {
  if (!locales.length || !locales.includes(defaultLocale)) throw new BuilderError('The default locale must be one of the locales');
  const next = clone(definition);
  next.locales = [defaultLocale, ...locales.filter((locale) => locale !== defaultLocale)];
  next.defaultLocale = defaultLocale;
  return next;
}

// ─── Conditions ──────────────────────────────────────────────────────────────

const ALL_TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null'] as const;

export type ConditionOperator = 'equals' | 'notEquals' | 'in' | 'contains' | 'greaterThan' | 'lessThan' | 'answered' | 'notAnswered' | 'isTrue' | 'isFalse';

/**
 * A condition on one field (`fieldPath` relative to the repeater item for
 * elements inside a repeater), as JSON Forms writes them.
 */
export function condition(fieldPath: string, operator: ConditionOperator, value?: unknown): Condition {
  const scope = pathToScope(fieldPath.split('.'));
  switch (operator) {
    case 'equals':
      return { scope, schema: { const: value } };
    case 'notEquals':
      return { scope, schema: { not: { const: value } } };
    case 'in':
      return { scope, schema: { enum: Array.isArray(value) ? value : [value] } };
    case 'contains':
      return { scope, schema: { type: 'array', contains: { const: value } }, failWhenUndefined: true };
    case 'greaterThan':
      return { scope, schema: { type: 'number', exclusiveMinimum: Number(value) }, failWhenUndefined: true };
    case 'lessThan':
      return { scope, schema: { type: 'number', exclusiveMaximum: Number(value) }, failWhenUndefined: true };
    case 'answered':
      return { scope, schema: { not: { enum: ['', null, []] } }, failWhenUndefined: true };
    case 'notAnswered':
      // An absent value has no JSON type: `not: { type: [every type] }` holds only for it.
      return { type: 'OR', conditions: [{ scope, schema: { not: { type: [...ALL_TYPES] } } }, { scope, schema: { enum: ['', null, []] } }] } as Condition;
    case 'isTrue':
      return { scope, schema: { const: true } };
    case 'isFalse':
      return { scope, schema: { not: { const: true } } };
    default: {
      const never: never = operator;
      throw new BuilderError(`Unknown operator ${String(never)}`);
    }
  }
}

export const allOf = (...conditions: Condition[]): Condition => ({ type: 'AND', conditions });
export const anyOf = (...conditions: Condition[]): Condition => ({ type: 'OR', conditions });

/** Reads back a condition made by `condition()` (for the builder's editor), or null for anything else. */
export function describeCondition(input: Condition): { field: string; operator: ConditionOperator; value?: unknown } | null {
  if (!isObject(input)) return null;
  const kind = (input as { type?: string }).type;
  if (kind === 'OR') {
    const list = (input as { conditions: Condition[] }).conditions;
    const first = list?.[0] as { scope?: string; schema?: JsonSchema } | undefined;
    if (list?.length === 2 && isObject(first?.schema?.not) && Array.isArray(first!.schema!.not!.type)) {
      const path = scopeToPath(first!.scope);
      return path ? { field: path.join('.'), operator: 'notAnswered' } : null;
    }
    return null;
  }
  if (kind === 'AND' || kind === 'LEAF') return null;
  const { scope, schema } = input as { scope?: string; schema?: JsonSchema };
  const path = scopeToPath(scope);
  if (!path || !schema) return null;
  const field = path.join('.');
  if ('const' in schema) return schema.const === true ? { field, operator: 'isTrue' } : { field, operator: 'equals', value: schema.const };
  if (isObject(schema.not) && 'const' in schema.not) return schema.not.const === true ? { field, operator: 'isFalse' } : { field, operator: 'notEquals', value: schema.not.const };
  if (isObject(schema.not) && Array.isArray(schema.not.enum)) return { field, operator: 'answered' };
  if (Array.isArray(schema.enum)) return { field, operator: 'in', value: schema.enum };
  if (isObject(schema.contains) && 'const' in schema.contains) return { field, operator: 'contains', value: schema.contains.const };
  if (typeof schema.exclusiveMinimum === 'number') return { field, operator: 'greaterThan', value: schema.exclusiveMinimum };
  if (typeof schema.exclusiveMaximum === 'number') return { field, operator: 'lessThan', value: schema.exclusiveMaximum };
  return null;
}

/** Children of an element, for tree views: `{ element, path }` (repeater details included). */
export function elementChildren(definition: FormDefinition, path: ElementPath) {
  const element = path.length ? elementAt(definition.uischema, path) : definition.uischema;
  if (!element) return [];
  return childrenOf(element).map(({ segment, element: child }) => ({ element: child, path: [...path, segment] as ElementPath }));
}
