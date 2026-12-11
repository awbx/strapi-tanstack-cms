/**
 * `validateDefinition(input)` (SPEC.md §9): whether a definition can be
 * saved and published. Errors block publishing; warnings (missing
 * translations, unknown piped names…) are shown to the editor.
 */
import { compile } from './ajv.ts';
import { formulaReferences, FormulaError, parseFormula } from './expression.ts';
import { builtinDefsUsed, BUILTIN_DEFS, choiceList, FILE_TYPES, fieldTypeOf, isStructureType, isValidFieldName } from './fields.ts';
import { isLocaleCode, isTranslatable, missingTranslations, walkTexts } from './i18n.ts';
import { safeLinkHref } from './links.ts';
import { pipedReferences } from './piping.ts';
import { resolveForm } from './resolve.ts';
import type { Condition, FormDefinition, JsonSchema, UISchemaElement } from './types.ts';
import { FORMAT_VERSION } from './types.ts';
import { fieldsContainer, isObject, listFields, scopeToPath, walkUi } from './walk.ts';
import { unsafePatternReason } from './regex-safety.ts';
import { DATE_LIMIT } from './validate.ts';

export interface DefinitionIssue {
  /** JSON pointer into the definition: `/schema/properties/email`, `/uischema/elements/2`. */
  pointer: string;
  message: string;
}

export interface DefinitionReport {
  ok: boolean;
  errors: DefinitionIssue[];
  warnings: DefinitionIssue[];
}

export const DEFINITION_LIMITS = { maxBytes: 1024 * 1024, maxFields: 300, maxPattern: 500, maxOptions: 1000 } as const;

const UI_TYPES = new Set(['Control', 'VerticalLayout', 'HorizontalLayout', 'Group', 'Categorization', 'Category', 'Label']);
/** File types never accepted (executables, scripts, SVG which can carry scripts). */
export const REFUSED_MIME = [/svg/i, /x-msdownload/i, /x-msdos/i, /x-executable/i, /x-sh\b/i, /javascript/i, /x-php/i, /html/i, /x-bat/i, /java-archive/i, /x-mach/i, /x-elf/i];
const MIME = /^[a-z]+\/([a-z0-9.+-]+|\*)$/i;

const pointer = (path: Array<string | number>) => `/${path.map((part) => String(part).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`;

export function validateDefinition(input: unknown): DefinitionReport {
  const errors: DefinitionIssue[] = [];
  const warnings: DefinitionIssue[] = [];
  const fail = (path: Array<string | number>, message: string) => errors.push({ pointer: pointer(path), message });
  const warn = (path: Array<string | number>, message: string) => warnings.push({ pointer: pointer(path), message });
  const done = () => ({ ok: errors.length === 0, errors, warnings });

  if (!isObject(input)) {
    fail([], 'The definition must be a JSON object');
    return done();
  }
  if (JSON.stringify(input).length > DEFINITION_LIMITS.maxBytes) fail([], `The definition is larger than ${DEFINITION_LIMITS.maxBytes / 1024} KB`);
  if (input.version !== FORMAT_VERSION) fail(['version'], `version must be ${FORMAT_VERSION}`);
  const locales = input.locales;
  if (!Array.isArray(locales) || locales.length === 0 || !locales.every(isLocaleCode)) fail(['locales'], 'locales must be a non-empty list of locale codes');
  else if (new Set(locales).size !== locales.length) fail(['locales'], 'locales must not repeat');
  if (!isLocaleCode(input.defaultLocale) || (Array.isArray(locales) && !locales.includes(input.defaultLocale))) fail(['defaultLocale'], 'defaultLocale must be one of locales');
  const schema = input.schema as JsonSchema;
  if (!isObject(schema) || schema.type !== 'object' || !isObject(schema.properties)) {
    fail(['schema'], 'schema must be a JSON Schema of type "object" with properties');
    return done();
  }
  const uischema = input.uischema as UISchemaElement;
  if (!isObject(uischema) || !UI_TYPES.has(String(uischema.type))) {
    fail(['uischema'], 'uischema must be a JSON Forms UI schema element');
    return done();
  }
  if (input.settings !== undefined && !isObject(input.settings)) fail(['settings'], 'settings must be an object');
  if (errors.length) return done();
  const definition = input as unknown as FormDefinition;

  // Fields.
  const checkContainer = (container: JsonSchema | undefined, path: Array<string | number>) => {
    if (!container?.properties) return;
    for (const name of container.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(container.properties, name)) fail([...path, 'required'], `"${name}" is required but is not a field`);
    }
    for (const [name, field] of Object.entries(container.properties)) {
      const at = [...path, 'properties', name];
      if (!isValidFieldName(name)) fail(at, `"${name}" is not a valid field name (a letter, then letters, digits or _)`);
      const type = fieldTypeOf(field);
      if (!type) {
        fail(at, `"${name}": unknown field type`);
        continue;
      }
      const ext = field['x-cms'] ?? {};
      for (const key of ['title', 'description'] as const) {
        if (field[key] !== undefined && !isTranslatable(field[key])) fail([...at, key], `${key} must be a text or a map of texts per locale`);
      }
      for (const node of collectPatterns(field)) {
        if (node.length > DEFINITION_LIMITS.maxPattern) fail(at, `"${name}": pattern longer than ${DEFINITION_LIMITS.maxPattern} characters`);
        try {
          new RegExp(node, 'u');
        } catch {
          fail(at, `"${name}": invalid pattern`);
          continue;
        }
        const unsafe = unsafePatternReason(node);
        if (unsafe) fail(at, `"${name}": unsafe pattern: ${unsafe}`);
      }
      const choices = choiceList(field);
      if (choices && ['select', 'multiSelect', 'radio', 'checkboxes', 'imageChoice', 'ranking'].includes(type)) {
        const values = choices.map((entry) => entry.const);
        if (choices.length === 0) fail(at, `"${name}": add at least one option`);
        if (choices.length > DEFINITION_LIMITS.maxOptions) fail(at, `"${name}": more than ${DEFINITION_LIMITS.maxOptions} options`);
        if (values.some((value) => typeof value !== 'string' || value === '')) fail(at, `"${name}": option values must be non-empty texts`);
        if (new Set(values).size !== values.length) fail(at, `"${name}": option values must be unique`);
      }
      if (FILE_TYPES.has(type)) {
        const accept = ext.accept ?? [];
        if (!Array.isArray(accept) || accept.length === 0) fail([...at, 'x-cms', 'accept'], `"${name}": list the accepted file types`);
        for (const mime of Array.isArray(accept) ? accept : []) {
          if (typeof mime !== 'string' || !MIME.test(mime)) fail([...at, 'x-cms', 'accept'], `"${name}": "${String(mime)}" is not a MIME type`);
          else if (REFUSED_MIME.some((pattern) => pattern.test(mime))) fail([...at, 'x-cms', 'accept'], `"${name}": ${mime} files cannot be accepted`);
        }
        if (ext.maxFileSize !== undefined && (typeof ext.maxFileSize !== 'number' || ext.maxFileSize <= 0)) fail([...at, 'x-cms', 'maxFileSize'], `"${name}": maxFileSize must be a number of bytes`);
      }
      for (const key of ['minDate', 'maxDate'] as const) {
        if (ext[key] !== undefined && !DATE_LIMIT.test(String(ext[key]))) fail([...at, 'x-cms', key], `"${name}": ${key} must be a date (YYYY-MM-DD), today, today+N or today-N`);
      }
      if (typeof ext.minDate === 'string' && typeof ext.maxDate === 'string' && /^\d/.test(ext.minDate) && /^\d/.test(ext.maxDate) && ext.minDate > ext.maxDate) {
        fail([...at, 'x-cms', 'maxDate'], `"${name}": maxDate is before minDate`);
      }
      if (type === 'collection' && (!isObject(ext.source) || typeof ext.source.collection !== 'string' || !ext.source.collection)) {
        fail([...at, 'x-cms', 'source'], `"${name}": choose the collection the options come from`);
      }
      if (type === 'calculated') {
        if (typeof ext.formula !== 'string') fail([...at, 'x-cms', 'formula'], `"${name}": a calculated field needs a formula`);
      }
      if (ext.link !== undefined && (!isObject(ext.link) || !safeLinkHref(ext.link.href))) {
        fail([...at, 'x-cms', 'link', 'href'], `"${name}": the link must be an https, http or mailto URL, or a path on the site`);
      }
      if (type === 'repeater') {
        if (!isObject(field.items) || field.items.type !== 'object') fail([...at, 'items'], `"${name}": a repeater's items must be objects`);
        else checkContainer(field.items, [...at, 'items']);
      }
    }
  };
  checkContainer(schema, ['schema']);
  const fields = listFields(definition);
  if (fields.length > DEFINITION_LIMITS.maxFields) fail(['schema'], `More than ${DEFINITION_LIMITS.maxFields} fields`);
  const fieldPaths = new Set(fields.map((field) => field.path));

  // Formulas: syntax, references, cycles.
  const dependsOn = new Map<string, string[]>();
  for (const field of fields) {
    if (field.type !== 'calculated') continue;
    const formula = field.schema['x-cms']?.formula;
    if (typeof formula !== 'string') continue;
    const at = ['schema', ...field.path.split('.').flatMap((part, index) => (index === 0 ? ['properties', part] : ['items', 'properties', part])), 'x-cms', 'formula'];
    try {
      const refs = formulaReferences(parseFormula(formula)).map((ref) => ref.join('.'));
      const known = refs.map((ref) => {
        const candidates = [ref, field.parent ? `${field.parent}.${ref}` : ''].filter(Boolean);
        const match = candidates.find((candidate) => fieldPaths.has(candidate) || fieldPaths.has(candidate.split('.').slice(0, -1).join('.')) || fieldPaths.has(candidate.split('.')[0]));
        if (!match) warn(at, `"${field.path}": the formula uses "${ref}", which is not a field`);
        return match ?? ref;
      });
      dependsOn.set(field.path, known.filter((ref) => fields.some((other) => other.path === ref && other.type === 'calculated')));
    } catch (problem) {
      fail(at, `"${field.path}": ${problem instanceof FormulaError ? problem.message : String(problem)}`);
    }
  }
  const cycle = findCycle(dependsOn);
  if (cycle) fail(['schema'], `Calculated fields depend on each other in a loop: ${cycle.join(' → ')}`);

  // UI schema.
  const shown = new Set<string>();
  const stepIds = new Map<string, number>();
  if (uischema.type === 'Categorization') {
    uischema.elements?.forEach((category, index) => {
      const id = category?.['x-cms']?.id;
      if (typeof id === 'string') {
        if (stepIds.has(id)) fail(['uischema', 'elements', index, 'x-cms', 'id'], `Two steps have the id "${id}"`);
        stepIds.set(id, index);
      }
    });
  }
  const checkCondition = (condition: Condition | undefined, at: Array<string | number>, repeater: string[] | undefined, label: string) => {
    if (!isObject(condition)) {
      fail(at, `${label}: the condition is missing`);
      return;
    }
    const kind = (condition as { type?: string }).type;
    if (kind === 'AND' || kind === 'OR') {
      const list = (condition as { conditions?: Condition[] }).conditions;
      if (!Array.isArray(list) || list.length === 0) fail(at, `${label}: ${kind} needs conditions`);
      else list.forEach((item, index) => checkCondition(item, [...at, 'conditions', index], repeater, label));
      return;
    }
    const scopePath = scopeToPath((condition as { scope?: unknown }).scope);
    if (!scopePath) {
      fail([...at, 'scope'], `${label}: the condition's scope must look like #/properties/<field>`);
      return;
    }
    const full = [...(repeater ?? []), ...scopePath].join('.');
    if (scopePath.length && !fieldPaths.has(full) && !fieldPaths.has(scopePath.join('.')) && !fieldPaths.has(full.split('.').slice(0, -1).join('.'))) {
      fail([...at, 'scope'], `${label}: the condition uses "${scopePath.join('.')}", which is not a field`);
    }
    if (kind !== 'LEAF') {
      const conditionSchema = (condition as { schema?: unknown }).schema;
      if (!isObject(conditionSchema)) fail([...at, 'schema'], `${label}: the condition needs a schema`);
      else {
        try {
          compile(conditionSchema);
        } catch (problem) {
          fail([...at, 'schema'], `${label}: ${(problem as Error).message}`);
        }
      }
    }
  };

  walkUi(uischema, (element, context) => {
    const at = ['uischema', ...context.path.flatMap((segment) => (segment === 'detail' ? ['options', 'detail'] : ['elements', segment]))];
    if (!UI_TYPES.has(String(element.type))) {
      fail(at, `Unknown UI element type "${String(element.type)}"`);
      return false;
    }
    if (element.type === 'Categorization' && context.path.length > 0) fail(at, 'Steps (Categorization) are only allowed at the top of the form');
    if (element.type === 'Category' && context.parent?.type !== 'Categorization') fail(at, 'A step (Category) must be inside the Categorization');
    if (context.parent?.type === 'Categorization' && element.type !== 'Category') fail(at, 'The Categorization holds steps (Category) only');
    const label = element.type === 'Control' ? `Field ${String(element.scope)}` : `${element.type}`;
    if (element.rule !== undefined) {
      if (!isObject(element.rule) || !['SHOW', 'HIDE', 'ENABLE', 'DISABLE'].includes(String(element.rule.effect))) fail([...at, 'rule'], `${label}: rule effect must be SHOW, HIDE, ENABLE or DISABLE`);
      else checkCondition(element.rule.condition, [...at, 'rule', 'condition'], context.repeater, label);
    }
    const ext = element['x-cms'];
    if (ext?.requiredWhen !== undefined) checkCondition(ext.requiredWhen, [...at, 'x-cms', 'requiredWhen'], context.repeater, label);
    if (element.type === 'Category' && ext?.next !== undefined) {
      if (!Array.isArray(ext.next)) fail([...at, 'x-cms', 'next'], 'next must be a list of { when, goto }');
      else {
        const own = typeof context.path[0] === 'number' ? context.path[0] : -1;
        ext.next.forEach((jump, index) => {
          checkCondition(jump?.when, [...at, 'x-cms', 'next', index, 'when'], undefined, `Step ${own + 1}`);
          const target = jump?.goto === 'submit' ? Infinity : stepIds.get(String(jump?.goto));
          if (target === undefined) fail([...at, 'x-cms', 'next', index, 'goto'], `Step ${own + 1}: no step has the id "${String(jump?.goto)}"`);
          else if (target <= own) fail([...at, 'x-cms', 'next', index, 'goto'], `Step ${own + 1}: skip logic can only go forward`);
        });
      }
    }
    if (element.type === 'Label') {
      const widget = ext?.widget;
      if (widget !== undefined && !isStructureType(widget)) warn(at, `Unknown element "${String(widget)}" (shown as a paragraph)`);
    }
    if (element.type === 'Control') {
      const own = scopeToPath(element.scope);
      if (!own || own.length === 0) {
        fail([...at, 'scope'], `Field scope "${String(element.scope)}" must look like #/properties/<field>`);
        return;
      }
      const container = fieldsContainer(schema, context.repeater);
      const full = [...(context.repeater ?? []), ...own].join('.');
      if (!container || own.length !== 1 || !container.properties?.[own[0]]) fail([...at, 'scope'], `"${own.join('.')}" is not a field${context.repeater ? ` of ${context.repeater.join('.')}` : ''}`);
      else if (shown.has(full)) warn(at, `"${full}" is shown twice`);
      shown.add(full);
    }
  });
  for (const field of fields) {
    if (!shown.has(field.path) && field.type !== 'hidden' && field.type !== 'calculated') warn(['schema'], `"${field.path}" is not shown anywhere in the layout`);
  }

  // Unknown $refs.
  for (const name of builtinDefsUsed(schema.properties)) if (!BUILTIN_DEFS[name] && !schema.$defs?.[name]) fail(['schema'], `$ref to unknown "${name}"`);

  // Texts: piped names and translations.
  walkTexts(definition, (path, text) => {
    const strings = typeof text === 'string' ? [text] : Object.values(text);
    for (const value of strings) {
      for (const ref of pipedReferences(value)) {
        const head = ref.split('.')[0];
        if (!fieldPaths.has(ref) && !fieldPaths.has(head)) warn(path, `"{{${ref}}}" does not name a field`);
      }
    }
  });
  for (const item of missingTranslations(definition)) warn(item.path, `Missing translation: ${item.locales.join(', ')}`);

  // The resolved schema must compile.
  if (errors.length === 0) {
    try {
      compile(resolveForm(definition).schema);
    } catch (problem) {
      fail(['schema'], `The schema does not compile: ${(problem as Error).message}`);
    }
  }
  return done();
}

function collectPatterns(schema: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (isObject(node)) {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'pattern' && typeof value === 'string') found.push(value);
        else visit(value);
      }
    }
  };
  visit(schema);
  return found;
}

function findCycle(graph: Map<string, string[]>): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (node: string): string[] | null => {
    if (state.get(node) === 'done') return null;
    if (state.get(node) === 'visiting') return [...stack.slice(stack.indexOf(node)), node];
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(node, 'done');
    return null;
  };
  for (const node of graph.keys()) {
    const cycle = visit(node);
    if (cycle) return cycle;
  }
  return null;
}
