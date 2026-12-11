/**
 * The builder's logic editors as plain data: conditions as rows ("field,
 * operator, value", all or any) compiled with the @cms/forms helpers and
 * read back with `describeCondition`; formula checks; which operators fit a
 * field type.
 */
import {
  allOf,
  anyOf,
  choiceOptions,
  condition,
  describeCondition,
  formulaReferences,
  FUNCTIONS,
  listFields,
  parseFormula,
  translate,
  type Condition,
  type ConditionOperator,
  type DataFieldType,
  type FieldInfo,
  type FormDefinition,
} from '@cms/forms';

export interface ConditionRow {
  field: string;
  operator: ConditionOperator;
  value?: unknown;
}

export interface ConditionModel {
  join: 'all' | 'any';
  rows: ConditionRow[];
}

const UNARY: ConditionOperator[] = ['answered', 'notAnswered', 'isTrue', 'isFalse'];
export const needsValue = (operator: ConditionOperator) => !UNARY.includes(operator);

/** Operators offered for a field type. */
export function operatorsFor(type: DataFieldType | undefined): ConditionOperator[] {
  switch (type) {
    case 'yesNo':
    case 'consent':
      return ['isTrue', 'isFalse', 'answered', 'notAnswered'];
    case 'number':
    case 'currency':
    case 'slider':
    case 'percentage':
    case 'rating':
    case 'scale':
    case 'calculated':
      return ['equals', 'notEquals', 'greaterThan', 'lessThan', 'answered', 'notAnswered'];
    case 'multiSelect':
    case 'checkboxes':
    case 'ranking':
      return ['contains', 'answered', 'notAnswered'];
    case 'select':
    case 'radio':
    case 'imageChoice':
    case 'country':
    case 'language':
    case 'collection':
      return ['equals', 'notEquals', 'in', 'answered', 'notAnswered'];
    default:
      return ['equals', 'notEquals', 'answered', 'notAnswered'];
  }
}

/** Reads a condition into rows, or null when the editor cannot show it (edited in the JSON tab). */
export function toModel(input: Condition | undefined): ConditionModel | null {
  if (!input) return { join: 'all', rows: [] };
  const single = describeCondition(input);
  if (single) return { join: 'all', rows: [single] };
  const kind = (input as { type?: string }).type;
  if (kind === 'AND' || kind === 'OR') {
    const rows = (input as { conditions: Condition[] }).conditions.map((item) => describeCondition(item));
    if (rows.every((row): row is ConditionRow => row !== null)) return { join: kind === 'AND' ? 'all' : 'any', rows };
  }
  return null;
}

const coerce = (row: ConditionRow, type: DataFieldType | undefined): unknown => {
  if (!needsValue(row.operator)) return undefined;
  const numeric = ['number', 'currency', 'slider', 'percentage', 'rating', 'scale', 'calculated'].includes(type ?? '');
  const one = (value: unknown) => (numeric && value !== '' && value !== undefined && !Number.isNaN(Number(value)) ? Number(value) : value);
  if (row.operator === 'in') return (Array.isArray(row.value) ? row.value : String(row.value ?? '').split(',').map((item) => item.trim()).filter(Boolean)).map(one);
  return one(row.value ?? '');
};

/** The condition of a model; undefined when it has no complete row. */
export function fromModel(model: ConditionModel, types: Record<string, DataFieldType | undefined> = {}): Condition | undefined {
  const rows = model.rows.filter((row) => row.field && (!needsValue(row.operator) || (row.value !== undefined && row.value !== '')));
  const conditions = rows.map((row) => condition(row.field, row.operator, coerce(row, types[row.field])));
  if (conditions.length === 0) return undefined;
  if (conditions.length === 1) return conditions[0];
  return model.join === 'all' ? allOf(...conditions) : anyOf(...conditions);
}

/**
 * Fields a condition on an element can test: the root fields, and inside a
 * repeatable group the item's own fields (scopes there are relative to the
 * item, SPEC.md §5) as `name` (not `group.name`).
 */
export function conditionFields(definition: FormDefinition, repeater?: string): Array<{ path: string; info: FieldInfo }> {
  return listFields(definition)
    .filter((field) => field.type !== 'repeater' && field.type !== 'password' && (repeater ? field.parent === repeater || !field.parent : !field.parent))
    .map((field) => ({ path: repeater && field.parent === repeater ? field.name : field.path, info: field }));
}

/** Option values and labels for a condition's value picker (choice fields). */
export function valueOptions(definition: FormDefinition, info: FieldInfo | undefined, locale: string): Array<{ value: string; label: string }> {
  if (!info) return [];
  return choiceOptions(info.type === 'multiSelect' || info.type === 'checkboxes' || info.type === 'ranking' ? info.schema : info.schema).map((option) => ({
    value: option.value,
    label: translate(option.label, locale, definition.defaultLocale) || option.value,
  }));
}

export interface FormulaCheck {
  ok: boolean;
  error?: string;
  /** References that name no field. */
  unknown: string[];
  references: string[];
}

/** Parses a formula and checks that every reference is a field (the same parser as the server, SPEC.md §7). */
export function checkFormula(definition: FormDefinition, formula: string, ownPath?: string): FormulaCheck {
  if (!formula.trim()) return { ok: false, error: 'empty', unknown: [], references: [] };
  try {
    const node = parseFormula(formula);
    const references = formulaReferences(node).map((path) => path.join('.'));
    const fields = listFields(definition);
    const own = ownPath ? fields.find((field) => field.path === ownPath) : undefined;
    const known = new Set<string>();
    for (const field of fields) {
      known.add(field.path);
      if (own?.parent && field.parent === own.parent) known.add(field.name);
    }
    // Parts of composites (`name.first`) and of repeaters (`attendees.ticket`) start with a field.
    const isKnown = (reference: string) => [...known].some((path) => reference === path || reference.startsWith(`${path}.`));
    const unknown = references.filter((reference) => !isKnown(reference));
    if (ownPath && references.includes(ownPath)) return { ok: false, error: 'self', unknown, references };
    return { ok: unknown.length === 0, unknown, references };
  } catch (error) {
    return { ok: false, error: (error as Error).message, unknown: [], references: [] };
  }
}

export const FORMULA_FUNCTIONS = Object.keys(FUNCTIONS).sort();
