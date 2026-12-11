/**
 * The condition engine (SPEC.md §5): JSON Forms rule conditions evaluated
 * against the answers, and what they decide for a whole form: which
 * elements show, which fields are required, which steps are on the path
 * (skip logic). The same code runs in the browser and on the server.
 */
import { compile } from './ajv.ts';
import { readPath } from './expression.ts';
import { fieldTypeOf } from './fields.ts';
import type { Condition, ControlElement, JsonSchema, Rule, UISchemaElement } from './types.ts';
import { childrenOf, fieldsContainer, isObject, scopeToPath } from './walk.ts';

const deepEqual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Whether a condition holds for `data` (the whole answers, or the repeater
 * item for elements inside a repeater). A malformed condition is false.
 */
export function evaluateCondition(condition: Condition | undefined, data: unknown): boolean {
  if (!isObject(condition)) return false;
  const kind = (condition as { type?: string }).type;
  if (kind === 'AND' || kind === 'OR') {
    const list = (condition as { conditions?: Condition[] }).conditions;
    if (!Array.isArray(list)) return false;
    return kind === 'AND' ? list.every((item) => evaluateCondition(item, data)) : list.some((item) => evaluateCondition(item, data));
  }
  const path = scopeToPath((condition as { scope?: unknown }).scope);
  if (!path) return false;
  const value = path.length ? readPath(data, path) : data;
  if (kind === 'LEAF') return deepEqual(value, (condition as { expectedValue?: unknown }).expectedValue);
  const schema = (condition as { schema?: unknown }).schema;
  if (!isObject(schema)) return false;
  if (value === undefined && (condition as { failWhenUndefined?: boolean }).failWhenUndefined) return false;
  try {
    return compile(schema)(value) === true;
  } catch {
    return false;
  }
}

/** Whether a rule leaves its element visible (ENABLE/DISABLE never hide). */
export function ruleShows(rule: Rule | undefined, data: unknown): boolean {
  if (!isObject(rule) || !rule.condition) return true;
  if (rule.effect === 'SHOW') return evaluateCondition(rule.condition, data);
  if (rule.effect === 'HIDE') return !evaluateCondition(rule.condition, data);
  return true;
}

/** Whether a rule leaves its element enabled. */
export function ruleEnables(rule: Rule | undefined, data: unknown): boolean {
  if (!isObject(rule) || !rule.condition) return true;
  if (rule.effect === 'ENABLE') return evaluateCondition(rule.condition, data);
  if (rule.effect === 'DISABLE') return !evaluateCondition(rule.condition, data);
  return true;
}

/**
 * The steps a visitor goes through, in order: from the first visible step,
 * "Next" follows the step's `x-cms.next` rules (first match; only forward
 * jumps count; `"submit"` ends the form) or else the following step, and
 * steps hidden by their rule are passed over.
 */
export function stepPath(uischema: UISchemaElement, data: unknown): number[] {
  if (uischema.type !== 'Categorization') return [];
  const steps = uischema.elements ?? [];
  const visible = (index: number) => ruleShows(steps[index]?.rule, data);
  const indexOfId = (id: string) => steps.findIndex((step) => step?.['x-cms']?.id === id);
  const path: number[] = [];
  let index = 0;
  while (index < steps.length && !visible(index)) index += 1;
  while (index < steps.length) {
    path.push(index);
    let next = index + 1;
    for (const jump of steps[index]?.['x-cms']?.next ?? []) {
      if (!isObject(jump) || !evaluateCondition(jump.when, data)) continue;
      if (jump.goto === 'submit') {
        next = steps.length;
        break;
      }
      const target = indexOfId(String(jump.goto));
      if (target > index) {
        next = target;
        break;
      }
    }
    while (next < steps.length && !visible(next)) next += 1;
    index = next;
  }
  return path;
}

export interface FieldState {
  /** Data path, dot-separated, with item indexes: `attendees.0.email`. */
  path: string;
  /** Field path without indexes: `attendees.email`. */
  field: string;
  visible: boolean;
  enabled: boolean;
  /** Required now: by the schema or by `requiredWhen`, and visible. */
  required: boolean;
  /** Index of the step that shows it. */
  step?: number;
}

export interface FormState {
  /** Steps on the visitor's path (multi-step forms), else []. */
  steps: number[];
  /** One entry per shown field (per repeater item). */
  fields: Map<string, FieldState>;
  /** Data paths of fields that are not shown: their answers are dropped. */
  hidden: Set<string>;
}

/**
 * What the conditions decide for these answers: visible, enabled and
 * required fields, and the step path. A field shown by several Controls is
 * visible when any of them is.
 */
export function formState(schema: JsonSchema, uischema: UISchemaElement, data: unknown): FormState {
  const steps = stepPath(uischema, data);
  const onPath = new Set(steps);
  const fields = new Map<string, FieldState>();
  const seen = new Set<string>();

  const visit = (element: UISchemaElement, context: { visible: boolean; enabled: boolean; scopeData: unknown; prefix: string[]; fieldPrefix: string[]; repeater?: string[]; step?: number }) => {
    if (!isObject(element)) return;
    const visible = context.visible && ruleShows(element.rule, context.scopeData);
    const enabled = context.enabled && ruleEnables(element.rule, context.scopeData);
    if (element.type === 'Control') {
      const own = scopeToPath((element as ControlElement).scope);
      if (!own) return;
      const path = [...context.prefix, ...own].join('.');
      const field = [...context.fieldPrefix, ...own].join('.');
      const container = fieldsContainer(schema, context.repeater);
      const propertySchema = own.length === 1 ? container?.properties?.[own[0]] : undefined;
      const statically = own.length === 1 && (container?.required ?? []).includes(own[0]);
      const when = element['x-cms']?.requiredWhen;
      const required = visible && (statically || (when !== undefined && evaluateCondition(when, context.scopeData)));
      seen.add(path);
      const previous = fields.get(path);
      if (!previous || (!previous.visible && visible)) fields.set(path, { path, field, visible, enabled, required, step: context.step });
      else if (visible) previous.required = previous.required || required;
      // A repeater: its detail layout once per item, conditions relative to the item.
      const detail = isObject(element.options) ? element.options.detail : undefined;
      if (isObject(detail) && fieldTypeOf(propertySchema) === 'repeater') {
        const items = readPath(context.scopeData, own);
        if (Array.isArray(items)) {
          items.forEach((item, index) =>
            visit(detail as unknown as UISchemaElement, {
              visible,
              enabled,
              scopeData: item,
              prefix: [...context.prefix, ...own, String(index)],
              fieldPrefix: [...context.fieldPrefix, ...own],
              repeater: [...(context.repeater ?? []), ...own],
              step: context.step,
            }),
          );
        }
      }
      return;
    }
    for (const { segment, element: child } of childrenOf(element)) {
      if (segment === 'detail') continue;
      let step = context.step;
      let childVisible = visible;
      if (element === uischema && element.type === 'Categorization' && typeof segment === 'number') {
        step = segment;
        childVisible = visible && onPath.has(segment);
      }
      visit(child, { ...context, visible: childVisible, enabled, step });
    }
  };
  visit(uischema, { visible: true, enabled: true, scopeData: data, prefix: [], fieldPrefix: [] });

  const hidden = new Set<string>();
  for (const path of seen) if (!fields.get(path)?.visible) hidden.add(path);
  return { steps, fields, hidden };
}
