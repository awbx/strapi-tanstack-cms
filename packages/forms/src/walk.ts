/**
 * Walking the UI schema and mapping scopes (`#/properties/a`) to data paths.
 */
import { fieldTypeOf } from './fields.ts';
import type { ControlElement, ElementPath, FieldInfo, FormDefinition, JsonSchema, UISchemaElement } from './types.ts';

/** `#/properties/a/properties/b` → `["a", "b"]`; `#` → `[]`; anything else → null. */
export function scopeToPath(scope: unknown): string[] | null {
  if (typeof scope !== 'string') return null;
  if (scope === '#' || scope === '#/') return [];
  if (!scope.startsWith('#/properties/')) return null;
  const parts = scope.slice(2).split('/');
  const path: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i] !== 'properties' || parts[i + 1] === undefined || parts[i + 1] === '') return null;
    path.push(parts[i + 1].replace(/~1/g, '/').replace(/~0/g, '~'));
  }
  return path;
}

export const pathToScope = (path: string[]) => (path.length ? `#/${path.map((part) => `properties/${part.replace(/~/g, '~0').replace(/\//g, '~1')}`).join('/')}` : '#');

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Children of an element, with the path segment that leads to each. */
export function childrenOf(element: UISchemaElement): Array<{ segment: number | 'detail'; element: UISchemaElement }> {
  const children: Array<{ segment: number | 'detail'; element: UISchemaElement }> = [];
  if (Array.isArray((element as { elements?: unknown }).elements)) {
    (element as { elements: UISchemaElement[] }).elements.forEach((child, index) => children.push({ segment: index, element: child }));
  }
  if (element.type === 'Control' && isObject(element.options) && isObject(element.options.detail)) {
    children.push({ segment: 'detail', element: element.options.detail as unknown as UISchemaElement });
  }
  return children;
}

export interface WalkContext {
  path: ElementPath;
  /** Index of the step (root Categorization's Category) the element is in. */
  step?: number;
  /** Inside a repeater's detail: the repeater's data path. */
  repeater?: string[];
  parent?: UISchemaElement;
}

/** Depth-first over every element; `visit` returning false skips the element's children. */
export function walkUi(root: UISchemaElement, visit: (element: UISchemaElement, context: WalkContext) => boolean | void) {
  const go = (element: UISchemaElement, context: WalkContext) => {
    if (!isObject(element)) return;
    if (visit(element, context) === false) return;
    for (const { segment, element: child } of childrenOf(element)) {
      const step = context.step ?? (context.path.length === 0 && root.type === 'Categorization' && typeof segment === 'number' ? segment : undefined);
      let repeater = context.repeater;
      if (segment === 'detail' && element.type === 'Control') {
        const own = scopeToPath(element.scope) ?? [];
        repeater = [...(context.repeater ?? []), ...own];
      }
      go(child, { path: [...context.path, segment], step, repeater, parent: element });
    }
  };
  go(root, { path: [] });
}

/** The element at a path, or undefined. */
export function elementAt(root: UISchemaElement, path: ElementPath): UISchemaElement | undefined {
  let current: UISchemaElement | undefined = root;
  for (const segment of path) {
    if (!current) return undefined;
    if (segment === 'detail') {
      current = current.type === 'Control' && isObject(current.options) && isObject(current.options.detail) ? (current.options.detail as unknown as UISchemaElement) : undefined;
    } else {
      const elements = (current as { elements?: UISchemaElement[] }).elements;
      current = Array.isArray(elements) ? elements[segment] : undefined;
    }
  }
  return current;
}

/** The schema at a data path (through `properties`, and `items` for arrays). */
export function schemaAt(schema: JsonSchema, path: string[]): JsonSchema | undefined {
  let current: JsonSchema | undefined = schema;
  for (const segment of path) {
    if (!current) return undefined;
    if (current.type === 'array' && current.items) current = current.items;
    const properties: Record<string, JsonSchema> | undefined = current.properties;
    current = properties && Object.prototype.hasOwnProperty.call(properties, segment) ? properties[segment] : undefined;
  }
  return current;
}

/** The properties of the object a field list lives in: the root, or a repeater's item. */
export function fieldsContainer(schema: JsonSchema, repeater: string[] | undefined): JsonSchema | undefined {
  if (!repeater || repeater.length === 0) return schema;
  const array = schemaAt(schema, repeater);
  return array?.type === 'array' ? array.items : undefined;
}

/**
 * Every field: the root's properties, then each repeater's item properties,
 * with the Control that shows it, its step and position. Fields follow the
 * order of the UI schema; fields without a Control come last, in schema order.
 */
export function listFields(definition: Pick<FormDefinition, 'schema' | 'uischema'>): FieldInfo[] {
  const controls = new Map<string, { control: ControlElement; path: ElementPath; step?: number }>();
  const order: string[] = [];
  walkUi(definition.uischema, (element, context) => {
    if (element.type !== 'Control') return;
    const own = scopeToPath(element.scope);
    if (!own) return;
    const key = [...(context.repeater ?? []), ...own].join('.');
    if (!controls.has(key)) {
      controls.set(key, { control: element, path: context.path, step: context.step });
      order.push(key);
    }
  });

  const fields: FieldInfo[] = [];
  const collect = (container: JsonSchema | undefined, prefix: string[], parent?: string) => {
    if (!container?.properties) return;
    const required = new Set(container.required ?? []);
    for (const [name, schema] of Object.entries(container.properties)) {
      const type = fieldTypeOf(schema);
      if (!type) continue;
      const path = [...prefix, name].join('.');
      const shown = controls.get(path);
      fields.push({
        path,
        name,
        type,
        schema,
        control: shown?.control,
        elementPath: shown?.path,
        step: shown?.step,
        required: required.has(name),
        ...(parent ? { parent } : {}),
      });
      if (type === 'repeater') collect(schema.items, [...prefix, name], path);
    }
  };
  collect(definition.schema, []);

  const rank = (path: string) => {
    const index = order.indexOf(path);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return fields.map((field, index) => ({ field, index })).sort((a, b) => rank(a.field.path) - rank(b.field.path) || a.index - b.index).map(({ field }) => field);
}

/** Steps of a multi-step form (root Categorization), else []. */
export function stepsOf(uischema: UISchemaElement) {
  return uischema.type === 'Categorization' ? uischema.elements : [];
}
