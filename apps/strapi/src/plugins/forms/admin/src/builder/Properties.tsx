/**
 * The property panel of the selected field or element. Every edit is a
 * @cms/forms builder helper (setFieldText, updateFieldSchema, setOptions,
 * setRule, setStepNext…), so the schema and the UI schema stay in step and
 * every change can be undone. Texts are edited in the builder's language
 * (the switcher above the canvas).
 */
import * as React from 'react';

import { Box, Button, Checkbox, Field, Flex, SingleSelect, SingleSelectOption, Textarea, TextInput, Typography } from '@strapi/design-system';
import { Plus, Trash } from '@strapi/icons';

import {
  changeFieldType,
  choiceOptions,
  createField,
  DATA_FIELD_TYPES,
  elementAt,
  FILE_TYPES,
  getOptions,
  isValidFieldName,
  listFields,
  renameField,
  setFieldText,
  setMatrix,
  setOptions,
  setRequired,
  setRequiredWhen,
  setRule,
  setStepNext,
  setText,
  setTranslation,
  stepsOf,
  translate,
  updateElementExtension,
  updateFieldSchema,
  type ChoiceOption,
  type Condition,
  type DataFieldType,
  type ElementPath,
  type FieldInfo,
  type FormDefinition,
  type JsonSchema,
  type RuleEffect,
  type Translatable,
  type UISchemaElement,
} from '@cms/forms';

import { ConditionEditor } from '../components/ConditionEditor';
import { NumberRow, SelectRow, TextRow, ToggleRow, TranslatableRow } from '../components/inputs';
import type { Change } from '../lib/history';
import { checkFormula, FORMULA_FUNCTIONS } from '../lib/logic';
import { typeName } from '../lib/palette';
import { useT, type Translate } from '../utils/i18n';
import { OptionsEditor } from './OptionsEditor';

export type Apply = (change: Change, coalesce?: string) => void;

interface Common {
  definition: FormDefinition;
  locale: string;
  apply: Apply;
  disabled: boolean;
}

const CHOICES = new Set<DataFieldType>(['select', 'multiSelect', 'radio', 'checkboxes', 'imageChoice', 'ranking']);
const OTHER = new Set<DataFieldType>(['select', 'multiSelect', 'radio', 'checkboxes']);
const TEXTS = new Set<DataFieldType>(['shortText', 'longText', 'password']);
const NUMBERS = new Set<DataFieldType>(['number', 'currency', 'slider', 'percentage']);
const LISTS = new Set<DataFieldType>(['multiSelect', 'checkboxes', 'file', 'imageCapture', 'repeater']);
const DEFAULTS = new Set<DataFieldType>(['shortText', 'longText', 'email', 'url', 'phone', 'number', 'currency', 'slider', 'percentage', 'select', 'radio', 'yesNo', 'country', 'language', 'color', 'date', 'time', 'hidden']);
const PREFILL = new Set<DataFieldType>(['shortText', 'longText', 'email', 'url', 'phone', 'number', 'currency', 'select', 'radio', 'country', 'language', 'hidden', 'fullName', 'date']);
const SOURCES = ['events', 'articles', 'categories', 'pages'];
const PROFILE_KEYS = ['email', 'firstname', 'lastname', 'fullName', 'phone', 'username', 'company', 'language'];
const ACCEPT = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/*', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/zip'];
const COUNTRIES_FOR_PHONE = ['FR', 'MA', 'BE', 'CH', 'CA', 'US', 'GB', 'DE', 'ES', 'IT', 'SN', 'TN', 'DZ'];

const own = (text: Translatable | undefined, locale: string, defaultLocale: string) => (typeof text === 'string' ? (locale === defaultLocale ? text : '') : (text?.[locale] ?? ''));

/** The `walkTexts` path of an element: `["uischema", "elements", 1, "options", "detail", "elements", 0]`. */
export function textPathOf(path: ElementPath): Array<string | number> {
  const result: Array<string | number> = ['uischema'];
  for (const segment of path) {
    if (segment === 'detail') result.push('options', 'detail');
    else result.push('elements', segment);
  }
  return result;
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <details open data-section={id} style={{ borderTop: '1px solid #eaeaef', paddingTop: 8 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14, color: '#32324d', padding: '4px 0' }}>{title}</summary>
      <Flex direction="column" alignItems="stretch" gap={3} paddingTop={2} paddingBottom={2}>
        {children}
      </Flex>
    </details>
  );
}

/** Show / hide / enable / disable an element on a condition (`rule`). */
function RuleEditor({ definition, locale, apply, disabled, path, repeater, exclude }: Common & { path: ElementPath; repeater?: string; exclude?: string[] }) {
  const { t } = useT();
  const element = elementAt(definition.uischema, path);
  const rule = element?.rule;
  const [effect, setEffect] = React.useState<RuleEffect | ''>(rule?.effect ?? '');
  React.useEffect(() => setEffect(rule?.effect ?? ''), [rule?.effect]);
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <SelectRow
        name="rule-effect"
        label={t('props.visibility', 'Visibility')}
        disabled={disabled}
        value={effect}
        onChange={(next) => {
          setEffect(next as RuleEffect | '');
          if (!next) apply((d) => setRule(d, path, undefined));
          else if (rule) apply((d) => setRule(d, path, { ...rule, effect: next as RuleEffect }));
        }}
        options={[
          { value: '', label: t('props.always', 'Always shown') },
          { value: 'SHOW', label: t('props.show', 'Shown only when…') },
          { value: 'HIDE', label: t('props.hide', 'Hidden when…') },
          { value: 'ENABLE', label: t('props.enable', 'Editable only when…') },
          { value: 'DISABLE', label: t('props.disable', 'Read-only when…') },
        ]}
      />
      {effect && (
        <ConditionEditor
          definition={definition}
          locale={locale}
          disabled={disabled}
          repeater={repeater}
          exclude={exclude}
          value={rule?.condition}
          onChange={(condition) => apply((d) => setRule(d, path, condition ? { effect: effect as RuleEffect, condition } : undefined))}
        />
      )}
    </Flex>
  );
}

function FormulaEditor({ definition, field, apply, disabled }: { definition: FormDefinition; field: FieldInfo; apply: Apply; disabled: boolean }) {
  const { t } = useT();
  const formula = String(field.schema['x-cms']?.formula ?? '');
  const [draft, setDraft] = React.useState(formula);
  React.useEffect(() => setDraft(formula), [formula]);
  const check = checkFormula(definition, draft, field.path);
  const names = listFields(definition).filter((other) => other.path !== field.path && other.type !== 'repeater' && other.type !== 'password');
  const save = (value: string) => {
    setDraft(value);
    if (checkFormula(definition, value, field.path).ok) apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { formula: value } }), `formula:${field.path}`);
  };
  const message = check.ok
    ? t('formula.ok', 'The formula is valid.')
    : check.error === 'empty'
      ? t('formula.empty', 'Write a formula, e.g. price * quantity')
      : check.error === 'self'
        ? t('formula.self', 'A calculated value cannot use itself.')
        : check.error
          ? t('formula.syntax', 'Syntax error: {error}', { error: check.error })
          : t('formula.unknown', 'No field named: {names}', { names: check.unknown.join(', ') });
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <Field.Root name="formula" error={check.ok ? undefined : message} hint={check.ok ? message : undefined}>
        <Field.Label>{t('formula.label', 'Formula')}</Field.Label>
        <Textarea disabled={disabled} value={draft} onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) => save(event.target.value)} style={{ fontFamily: 'monospace' }} />
        <Field.Hint />
        <Field.Error />
      </Field.Root>
      <Typography variant="pi" textColor="neutral600">{t('formula.fields', 'Fields (click to insert):')}</Typography>
      <Flex gap={1} wrap="wrap">
        {names.map((other) => (
          <Button key={other.path} size="S" variant="tertiary" disabled={disabled} onClick={() => save(`${draft}${draft && !draft.endsWith(' ') ? ' ' : ''}${other.path}`)}>
            {other.path}
          </Button>
        ))}
      </Flex>
      <Typography variant="pi" textColor="neutral600">
        {t('formula.functions', 'Functions:')} {FORMULA_FUNCTIONS.join(', ')}. {t('formula.operators', 'Operators: + - * / %, == != < <= > >=, && || !, cond ? a : b.')}
      </Typography>
    </Flex>
  );
}

function MatrixEditor({ definition, field, locale, apply, disabled }: { definition: FormDefinition; field: FieldInfo; locale: string; apply: Apply; disabled: boolean }) {
  const { t } = useT();
  const rows: ChoiceOption[] = Object.entries(field.schema.properties ?? {}).map(([value, schema]) => ({ value, label: (schema.title as Translatable) ?? value }));
  const first = Object.values(field.schema.properties ?? {})[0];
  const columns = choiceOptions(first);
  return (
    <>
      <OptionsEditor title={t('matrix.rows', 'Rows (questions)')} options={rows} locale={locale} defaultLocale={definition.defaultLocale} disabled={disabled} onChange={(next) => apply((d) => setMatrix(d, field.path, next, columns), `matrix-rows:${field.path}`)} />
      <OptionsEditor title={t('matrix.columns', 'Columns (answers)')} options={columns} locale={locale} defaultLocale={definition.defaultLocale} disabled={disabled} onChange={(next) => apply((d) => setMatrix(d, field.path, rows, next), `matrix-columns:${field.path}`)} />
    </>
  );
}

/** "Other…" on or off: the schema becomes (or stops being) `anyOf: [{ oneOf }, { type: string }]`. */
function toggleOther(definition: FormDefinition, field: FieldInfo, allowOther: boolean): FormDefinition {
  const created = createField(field.type, { options: getOptions(definition, field.path), allowOther }).schema;
  const patch: Partial<JsonSchema> = field.schema.type === 'array' ? { items: created.items } : { oneOf: created.oneOf, anyOf: created.anyOf };
  return updateFieldSchema(definition, field.path, { ...patch, 'x-cms': { allowOther: allowOther || undefined } });
}

function translatableExt(definition: FormDefinition, field: FieldInfo, key: string, locale: string, value: string) {
  return setFieldText(definition, field.path, key, locale, value);
}

export function FieldProperties({ definition, locale, apply, disabled, fieldPath, onRenamed }: Common & { fieldPath: string; onRenamed: (path: string) => void }) {
  const { t, locale: adminLocale } = useT();
  const field = listFields(definition).find((candidate) => candidate.path === fieldPath);
  const [name, setName] = React.useState(field?.name ?? '');
  React.useEffect(() => setName(field?.name ?? ''), [field?.name]);
  if (!field) return null;
  const { schema, type } = field;
  const x = schema['x-cms'] ?? {};
  const ui = field.control?.['x-cms'] ?? {};
  const dl = definition.defaultLocale;
  const text = (key: string, value: Translatable | undefined, label: string, multiline = false, hint?: string) => (
    <TranslatableRow
      name={`${key}-${field.path}`}
      label={label}
      hint={hint}
      multiline={multiline}
      disabled={disabled}
      value={value}
      locale={locale}
      defaultLocale={dl}
      onChange={(next) => apply((d) => setFieldText(d, field.path, key, locale, next), `${key}:${field.path}:${locale}`)}
    />
  );
  const num = (key: keyof JsonSchema & string, label: string, hint?: string, step?: number) => (
    <NumberRow name={`${key}-${field.path}`} label={label} hint={hint} step={step} disabled={disabled} value={schema[key] as number | undefined} onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { [key]: value }), `${key}:${field.path}`)} />
  );
  const extText = (key: string, label: string) => text(key, x[key] as Translatable | undefined, label);
  const nameError = name !== field.name && !isValidFieldName(name) ? t('props.badName', 'A letter, then letters, digits or _ (64 at most).') : undefined;
  const repeater = field.parent;
  const fileType = FILE_TYPES.has(type);
  const prefill = x.prefill as { param?: string; profile?: string } | undefined;
  const messages = (x.messages ?? {}) as Record<string, Translatable>;
  const setMessage = (keyword: string, value: string) =>
    apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { messages: { ...messages, [keyword]: setTranslation(messages[keyword], locale, value, dl) } } }), `message:${keyword}:${field.path}:${locale}`);

  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="field-properties">
      <Typography variant="delta">{typeName(type, adminLocale)}</Typography>
      <Box>
        <Section id="general" title={t('props.general', 'General')}>
          {type !== 'consent' && text('title', schema.title, t('props.label', 'Label'))}
          {type === 'consent' && text('title', schema.title, t('props.consentText', 'Consent text'), true)}
          {text('description', schema.description, t('props.description', 'Description (above the field)'), true)}
          {field.control && !['yesNo', 'consent', 'rating', 'scale', 'matrix', 'ranking', 'calculated', 'repeater', 'signature', 'mapPin', 'checkboxes', 'radio', 'imageChoice'].includes(type) &&
            text('placeholder', ui.placeholder as Translatable | undefined, t('props.placeholder', 'Placeholder'))}
          {field.control && text('help', ui.help as Translatable | undefined, t('props.help', 'Help (under the field)'), true)}
          {type !== 'calculated' && type !== 'hidden' && (
            <ToggleRow name="required" label={t('props.required', 'Required')} disabled={disabled} checked={field.required} onChange={(required) => apply((d) => setRequired(d, field.path, required))} />
          )}
          <Field.Root name="field-name" error={nameError} hint={t('props.nameHint', 'The answer’s key in exports and webhooks. Renaming updates conditions, formulas and piping.')}>
            <Field.Label>{t('props.name', 'Field name')}</Field.Label>
            <TextInput
              disabled={disabled}
              value={name}
              onChange={(event: React.ChangeEvent<HTMLInputElement>) => setName(event.target.value)}
              onBlur={() => {
                if (name === field.name || !isValidFieldName(name)) return;
                const parent = field.parent ? `${field.parent}.` : '';
                apply((d) => renameField(d, field.path, name));
                onRenamed(`${parent}${name}`);
              }}
            />
            <Field.Hint />
            <Field.Error />
          </Field.Root>
          {type !== 'hidden' && type !== 'repeater' && (
            <SelectRow
              name="field-type"
              label={t('props.type', 'Type')}
              hint={t('props.typeHint', 'Changing the type keeps the label, required and options.')}
              disabled={disabled}
              value={type}
              onChange={(next) => apply((d) => changeFieldType(d, field.path, next as DataFieldType))}
              options={DATA_FIELD_TYPES.filter((candidate) => candidate !== 'hidden' && candidate !== 'repeater').map((candidate) => ({ value: candidate, label: typeName(candidate, adminLocale) }))}
            />
          )}
        </Section>

        <Section id="specific" title={t('props.specific', 'Options and limits')}>
          {CHOICES.has(type) && (
            <OptionsEditor
              options={getOptions(definition, field.path)}
              locale={locale}
              defaultLocale={dl}
              withImages={type === 'imageChoice'}
              disabled={disabled}
              onChange={(options) => apply((d) => setOptions(d, field.path, options), `options:${field.path}`)}
            />
          )}
          {OTHER.has(type) && (
            <>
              <ToggleRow name="allow-other" label={t('props.allowOther', 'Offer “Other…” with a free answer')} disabled={disabled} checked={Boolean(x.allowOther)} onChange={(on) => apply((d) => toggleOther(d, field, on))} />
              {x.allowOther ? extText('otherLabel', t('props.otherLabel', 'Label of “Other…”')) : null}
            </>
          )}
          {(type === 'select' || type === 'multiSelect') && (
            <ToggleRow name="searchable" label={t('props.searchable', 'Search box over the options')} disabled={disabled} checked={Boolean(x.searchable)} onChange={(on) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { searchable: on || undefined } }))} />
          )}
          {type === 'imageChoice' && (
            <ToggleRow
              name="multiple"
              label={t('props.multiple', 'Several answers')}
              disabled={disabled}
              checked={schema.type === 'array'}
              onChange={(multiple) =>
                apply((d) => {
                  const created = createField('imageChoice', { options: getOptions(d, field.path), multiple }).schema;
                  return updateFieldSchema(d, field.path, multiple ? { type: 'array', uniqueItems: true, items: created.items, oneOf: undefined } : { type: 'string', oneOf: created.oneOf, items: undefined, uniqueItems: undefined, minItems: undefined, maxItems: undefined });
                })
              }
            />
          )}
          {type === 'matrix' && <MatrixEditor definition={definition} field={field} locale={locale} apply={apply} disabled={disabled} />}
          {TEXTS.has(type) && !(type === 'password' && x.pin) && (
            <>
              {num('minLength', t('props.minLength', 'Minimum length'))}
              {num('maxLength', t('props.maxLength', 'Maximum length'))}
            </>
          )}
          {(type === 'shortText' || type === 'longText') && (
            <>
              <TextRow
                name="pattern"
                label={t('props.pattern', 'Pattern (regular expression)')}
                hint={t('props.patternHint', 'e.g. ^[A-Z]{2}[0-9]{4}$')}
                disabled={disabled}
                value={String(schema.pattern ?? '')}
                onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { pattern: value || undefined }), `pattern:${field.path}`)}
              />
              {schema.pattern ? (
                <TranslatableRow name="pattern-message" label={t('props.patternMessage', 'Message when the pattern does not match')} disabled={disabled} value={messages.pattern} locale={locale} defaultLocale={dl} onChange={(value) => setMessage('pattern', value)} />
              ) : null}
            </>
          )}
          {type === 'password' && (
            <ToggleRow
              name="pin"
              label={t('props.pin', 'Digits only (a PIN, 4 to 8 digits)')}
              disabled={disabled}
              checked={Boolean(x.pin)}
              onChange={(pin) =>
                apply((d) => updateFieldSchema(d, field.path, pin ? { pattern: '^[0-9]{4,8}$', minLength: undefined, maxLength: undefined, 'x-cms': { pin: true } } : { pattern: undefined, minLength: 8, maxLength: 200, 'x-cms': { pin: undefined } }))
              }
            />
          )}
          {NUMBERS.has(type) && (
            <>
              {num('minimum', t('props.minimum', 'Minimum'))}
              {num('maximum', t('props.maximum', 'Maximum'))}
              {type !== 'currency' && num('multipleOf', t('props.step', 'Step'), t('props.stepHint', 'e.g. 1 for whole numbers, 0.5 for halves'))}
            </>
          )}
          {type === 'number' && (
            <ToggleRow name="integer" label={t('props.integer', 'Whole numbers only')} disabled={disabled} checked={schema.type === 'integer'} onChange={(integer) => apply((d) => updateFieldSchema(d, field.path, { type: integer ? 'integer' : 'number' }))} />
          )}
          {type === 'currency' && (
            <TextRow name="currency" label={t('props.currency', 'Currency (ISO code)')} disabled={disabled} value={String(x.currency ?? 'EUR')} onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { currency: value.toUpperCase().slice(0, 3) || undefined } }), `currency:${field.path}`)} />
          )}
          {type === 'phone' && (
            <SelectRow
              name="default-country"
              label={t('props.defaultCountry', 'Preselected country code')}
              disabled={disabled}
              value={String(x.defaultCountry ?? '')}
              onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { defaultCountry: value || undefined } }))}
              options={[{ value: '', label: '—' }, ...COUNTRIES_FOR_PHONE.map((code) => ({ value: code, label: code }))]}
            />
          )}
          {type === 'rating' && num('maximum', t('props.stars', 'Number of stars'))}
          {type === 'scale' && (
            <>
              <ToggleRow
                name="nps"
                label={t('props.nps', 'Net Promoter Score (0 to 10)')}
                disabled={disabled}
                checked={Boolean(x.nps)}
                onChange={(nps) => apply((d) => updateFieldSchema(d, field.path, nps ? { minimum: 0, maximum: 10, 'x-cms': { nps: true } } : { minimum: 1, maximum: 5, 'x-cms': { nps: undefined } }))}
              />
              {!x.nps && num('minimum', t('props.minimum', 'Minimum'))}
              {!x.nps && num('maximum', t('props.maximum', 'Maximum'))}
            </>
          )}
          {(type === 'scale' || type === 'slider' || type === 'rating') && (
            <>
              {extText('minLabel', t('props.minLabel', 'Label at the low end'))}
              {extText('maxLabel', t('props.maxLabel', 'Label at the high end'))}
            </>
          )}
          {type === 'yesNo' && (
            <>
              {extText('yesLabel', t('props.yesLabel', '“Yes” button'))}
              {extText('noLabel', t('props.noLabel', '“No” button'))}
            </>
          )}
          {type === 'collection' && (
            <>
              <SelectRow
                name="source"
                label={t('props.source', 'Options from')}
                disabled={disabled}
                value={String((x.source as { collection?: string } | undefined)?.collection ?? 'events')}
                onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { source: { collection: value } } }))}
                options={SOURCES.map((source) => ({ value: source, label: source }))}
              />
              <TextRow
                name="filters"
                label={t('props.filters', 'Only entries where (one per line: field=value)')}
                hint={t('props.filtersHint', 'events: category, eventStatus, isFeatured · articles: category')}
                multiline
                disabled={disabled}
                value={Object.entries(((x.source as { filters?: Record<string, unknown> } | undefined)?.filters ?? {})).map(([key, value]) => `${key}=${value}`).join('\n')}
                onChange={(value) => {
                  const filters = Object.fromEntries(
                    value
                      .split('\n')
                      .map((line) => line.split('='))
                      .filter((parts) => parts.length === 2 && parts[0].trim())
                      .map(([key, raw]) => [key.trim(), raw.trim() === 'true' ? true : raw.trim() === 'false' ? false : raw.trim()]),
                  );
                  const source = { collection: String((x.source as { collection?: string } | undefined)?.collection ?? 'events'), ...(Object.keys(filters).length ? { filters } : {}) };
                  apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { source } }), `filters:${field.path}`);
                }}
              />
            </>
          )}
          {fileType && (
            <>
              <Typography variant="sigma" textColor="neutral600">{t('props.accept', 'Accepted file types')}</Typography>
              <Flex direction="column" alignItems="flex-start" gap={1}>
                {(type === 'signature' ? ['image/png'] : ACCEPT).map((mime) => {
                  const accepted = Array.isArray(x.accept) ? (x.accept as string[]) : [];
                  return (
                    <Checkbox
                      key={mime}
                      disabled={disabled || type === 'signature'}
                      checked={accepted.includes(mime)}
                      onCheckedChange={(checked: boolean) => {
                        const next = checked ? [...accepted, mime] : accepted.filter((item) => item !== mime);
                        if (next.length) apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { accept: next } }));
                      }}
                    >
                      {mime}
                    </Checkbox>
                  );
                })}
              </Flex>
              <NumberRow
                name="max-file-size"
                label={t('props.maxFileSize', 'Largest file (MB)')}
                hint={t('props.maxFileSizeHint', 'The server’s limit (FORMS_MAX_FILE_MB) applies too.')}
                step={0.5}
                disabled={disabled}
                value={x.maxFileSize ? Math.round((Number(x.maxFileSize) / 1024 / 1024) * 10) / 10 : undefined}
                onChange={(mb) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { maxFileSize: mb ? Math.round(mb * 1024 * 1024) : undefined } }), `size:${field.path}`)}
              />
            </>
          )}
          {LISTS.has(type) && (
            <>
              {num('minItems', type === 'repeater' ? t('props.minItemsGroup', 'At least (items)') : fileType ? t('props.minFiles', 'At least (files)') : t('props.minItems', 'At least (choices)'))}
              {num('maxItems', type === 'repeater' ? t('props.maxItemsGroup', 'At most (items)') : fileType ? t('props.maxFiles', 'At most (files)') : t('props.maxItems', 'At most (choices)'))}
            </>
          )}
          {type === 'imageChoice' && schema.type === 'array' && (
            <>
              {num('minItems', t('props.minItems', 'At least (choices)'))}
              {num('maxItems', t('props.maxItems', 'At most (choices)'))}
            </>
          )}
          {type === 'repeater' && (
            <>
              {extText('addLabel', t('props.addLabel', '“Add” button'))}
              {extText('removeLabel', t('props.removeLabel', '“Remove” button'))}
            </>
          )}
          {type === 'mapPin' && (
            <>
              <NumberRow name="lat" label={t('props.lat', 'Map centre: latitude')} step={0.0001} disabled={disabled} value={(x.center as { lat: number } | undefined)?.lat} onChange={(lat) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { center: { lat: lat ?? 0, lng: (x.center as { lng: number } | undefined)?.lng ?? 0 } } }), `lat:${field.path}`)} />
              <NumberRow name="lng" label={t('props.lng', 'Map centre: longitude')} step={0.0001} disabled={disabled} value={(x.center as { lng: number } | undefined)?.lng} onChange={(lng) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { center: { lat: (x.center as { lat: number } | undefined)?.lat ?? 0, lng: lng ?? 0 } } }), `lng:${field.path}`)} />
              <NumberRow name="zoom" label={t('props.zoom', 'Zoom (1–18)')} disabled={disabled} value={x.zoom as number | undefined} onChange={(zoom) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { zoom: zoom ? Math.min(18, Math.max(1, zoom)) : undefined } }), `zoom:${field.path}`)} />
            </>
          )}
          {type === 'consent' && (
            <>
              <TextRow
                name="link-href"
                label={t('props.linkHref', 'Link (terms, privacy policy)')}
                disabled={disabled}
                value={String((x.link as { href?: string } | undefined)?.href ?? '')}
                onChange={(href) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { link: href ? { ...((x.link as object) ?? {}), href } : undefined } }), `link:${field.path}`)}
              />
              {(x.link as { href?: string } | undefined)?.href ? (
                <TranslatableRow
                  name="link-label"
                  label={t('props.linkLabel', 'Link text')}
                  disabled={disabled}
                  value={(x.link as { label?: Translatable }).label}
                  locale={locale}
                  defaultLocale={dl}
                  onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { link: { ...(x.link as { href: string }), label: setTranslation((x.link as { label?: Translatable }).label, locale, value, dl) } } }), `link-label:${field.path}:${locale}`)}
                />
              ) : null}
            </>
          )}
          {type === 'richText' && (
            <Flex gap={2} wrap="wrap">
              {(['bold', 'italic', 'underline', 'link'] as const).map((mark) => {
                const marks = (x.marks as Array<'bold' | 'italic' | 'underline' | 'link'> | undefined) ?? ['bold', 'italic', 'link'];
                return (
                  <Checkbox key={mark} disabled={disabled} checked={marks.includes(mark)} onCheckedChange={(checked: boolean) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { marks: checked ? [...marks, mark] : marks.filter((item) => item !== mark) } }))}>
                    {mark}
                  </Checkbox>
                );
              })}
            </Flex>
          )}
          {type === 'calculated' && (
            <>
              <FormulaEditor definition={definition} field={field} apply={apply} disabled={disabled} />
              <SelectRow
                name="display"
                label={t('props.display', 'Shown as')}
                disabled={disabled}
                value={String(x.display ?? 'number')}
                onChange={(display) => apply((d) => updateFieldSchema(d, field.path, { type: display === 'text' ? 'string' : 'number', 'x-cms': { display: display as 'number' | 'currency' | 'percentage' | 'text' } }))}
                options={[
                  { value: 'number', label: t('props.displayNumber', 'Number') },
                  { value: 'currency', label: t('props.displayCurrency', 'Amount') },
                  { value: 'percentage', label: t('props.displayPercentage', 'Percentage') },
                  { value: 'text', label: t('props.displayText', 'Text') },
                ]}
              />
              {x.display === 'currency' && (
                <TextRow name="calc-currency" label={t('props.currency', 'Currency (ISO code)')} disabled={disabled} value={String(x.currency ?? 'EUR')} onChange={(value) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { currency: value.toUpperCase().slice(0, 3) || undefined } }), `currency:${field.path}`)} />
              )}
            </>
          )}
          {DEFAULTS.has(type) && (
            <DefaultValue field={field} definition={definition} locale={locale} apply={apply} disabled={disabled} t={t} />
          )}
          {PREFILL.has(type) && (
            <>
              <SelectRow
                name="prefill"
                label={type === 'hidden' ? t('props.hiddenSource', 'Value from') : t('props.prefill', 'Prefill from')}
                disabled={disabled}
                value={prefill?.param !== undefined ? 'param' : prefill?.profile ? 'profile' : ''}
                onChange={(kind) =>
                  apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { prefill: kind === 'param' ? { param: field.name } : kind === 'profile' ? { profile: 'email' } : undefined } }))
                }
                options={[
                  { value: '', label: t('props.prefillNone', 'Nothing') },
                  { value: 'param', label: t('props.prefillParam', 'A URL parameter (?name=value)') },
                  { value: 'profile', label: t('props.prefillProfile', 'The signed-in visitor’s profile') },
                ]}
              />
              {prefill?.param !== undefined && (
                <TextRow
                  name="prefill-param"
                  label={t('props.param', 'URL parameter')}
                  hint={t('props.paramHint', 'e.g. utm_source: /forms/slug?utm_source=newsletter')}
                  disabled={disabled}
                  value={prefill.param}
                  onChange={(param) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { prefill: { param: param.replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 64) } } }), `param:${field.path}`)}
                />
              )}
              {prefill?.profile && (
                <SelectRow
                  name="prefill-profile"
                  label={t('props.profile', 'Profile field')}
                  disabled={disabled}
                  value={prefill.profile}
                  onChange={(profile) => apply((d) => updateFieldSchema(d, field.path, { 'x-cms': { prefill: { profile } as never } }))}
                  options={PROFILE_KEYS.map((key) => ({ value: key, label: key }))}
                />
              )}
            </>
          )}
          {field.required && type !== 'calculated' && type !== 'hidden' && (
            <TranslatableRow name="required-message" label={t('props.requiredMessage', 'Message when left empty (optional)')} disabled={disabled} value={messages.required} locale={locale} defaultLocale={dl} onChange={(value) => setMessage('required', value)} />
          )}
        </Section>

        {field.elementPath && (
          <Section id="logic" title={t('props.logic', 'Conditions')}>
            <RuleEditor definition={definition} locale={locale} apply={apply} disabled={disabled} path={field.elementPath} repeater={repeater} exclude={[field.path]} />
            {type !== 'calculated' && (
              <ConditionEditor
                label={t('props.requiredWhen', 'Also required when')}
                definition={definition}
                locale={locale}
                disabled={disabled}
                repeater={repeater}
                exclude={[field.path]}
                value={ui.requiredWhen as Condition | undefined}
                onChange={(condition) => apply((d) => setRequiredWhen(d, field.elementPath!, condition))}
              />
            )}
          </Section>
        )}
      </Box>
    </Flex>
  );
}

function DefaultValue({ field, definition, locale, apply, disabled, t }: { field: FieldInfo; definition: FormDefinition; locale: string; apply: Apply; disabled: boolean; t: Translate }) {
  const options = choiceOptions(field.schema);
  const set = (value: unknown) => apply((d) => updateFieldSchema(d, field.path, { default: value === '' ? undefined : value }), `default:${field.path}`);
  if (options.length) {
    return (
      <SelectRow
        name="default"
        label={t('props.default', 'Default answer')}
        disabled={disabled}
        value={String(field.schema.default ?? '')}
        onChange={set}
        options={[{ value: '', label: '—' }, ...options.map((option) => ({ value: option.value, label: translate(option.label, locale, definition.defaultLocale) }))]}
      />
    );
  }
  if (field.type === 'yesNo') {
    return (
      <SelectRow
        name="default"
        label={t('props.default', 'Default answer')}
        disabled={disabled}
        value={field.schema.default === undefined ? '' : String(field.schema.default)}
        onChange={(value) => set(value === '' ? '' : value === 'true')}
        options={[{ value: '', label: '—' }, { value: 'true', label: t('inputs.on', 'Yes') }, { value: 'false', label: t('inputs.off', 'No') }]}
      />
    );
  }
  if (['number', 'currency', 'slider', 'percentage'].includes(field.type)) {
    return <NumberRow name="default" label={t('props.default', 'Default answer')} disabled={disabled} value={field.schema.default as number | undefined} onChange={(value) => set(value ?? '')} />;
  }
  return <TextRow name="default" label={field.type === 'hidden' ? t('props.hiddenDefault', 'Value when nothing fills it') : t('props.default', 'Default answer')} disabled={disabled} value={String(field.schema.default ?? '')} onChange={set} />;
}

/** Headings, paragraphs, images, sections and steps. */
export function ElementProperties({ definition, locale, apply, disabled, path }: Common & { path: ElementPath }) {
  const { t } = useT();
  const element = elementAt(definition.uischema, path) as (UISchemaElement & { label?: Translatable; text?: Translatable }) | undefined;
  if (!element) return null;
  const dl = definition.defaultLocale;
  const ext = element['x-cms'] ?? {};
  const textPath = textPathOf(path);
  const setTextAt = (key: Array<string | number>, value: string, coalesce: string) => apply((d) => setText(d, [...textPath, ...key], locale, value), `${coalesce}:${path.join('/')}:${locale}`);
  const widget = element.type === 'Label' ? String(ext.widget ?? 'paragraph') : element.type === 'Category' ? 'step' : 'section';
  const isStep = element.type === 'Category' && path.length === 1;
  const steps = stepsOf(definition.uischema);
  // Elements inside a repeatable group test its item's fields.
  const repeater = (() => {
    for (let index = path.length - 1; index >= 0; index -= 1) {
      if (path[index] === 'detail') {
        const control = elementAt(definition.uischema, path.slice(0, index));
        const scope = (control as { scope?: string } | undefined)?.scope;
        return scope ? scope.replace(/^#\/properties\//, '').replace(/\/properties\//g, '.') : undefined;
      }
    }
    return undefined;
  })();

  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="element-properties">
      <Typography variant="delta">{widget}</Typography>
      {(widget === 'heading' || widget === 'paragraph') && (
        <TranslatableRow
          name="text"
          label={t('props.text', 'Text')}
          hint={t('props.pipingHint', 'Insert answers with {{fieldName}}, e.g. Thanks {{name.first}}!')}
          multiline={widget === 'paragraph'}
          disabled={disabled}
          value={element.text}
          locale={locale}
          defaultLocale={dl}
          onChange={(value) => setTextAt(['text'], value, 'text')}
        />
      )}
      {widget === 'heading' && (
        <SelectRow name="level" label={t('props.level', 'Level')} disabled={disabled} value={String(ext.level ?? 2)} onChange={(level) => apply((d) => updateElementExtension(d, path, { level: Number(level) }))} options={['2', '3', '4'].map((level) => ({ value: level, label: `H${level}` }))} />
      )}
      {widget === 'image' && (
        <>
          <TextRow name="src" label={t('props.src', 'Image URL')} hint={t('props.srcHint', 'From the Media Library: copy the file’s URL.')} disabled={disabled} value={String(ext.src ?? '')} onChange={(src) => apply((d) => updateElementExtension(d, path, { src }), `src:${path.join('/')}`)} />
          <TranslatableRow name="alt" label={t('props.alt', 'Alternative text')} disabled={disabled} value={ext.alt as Translatable | undefined} locale={locale} defaultLocale={dl} onChange={(value) => setTextAt(['x-cms', 'alt'], value, 'alt')} />
        </>
      )}
      {(element.type === 'Group' || element.type === 'Category') && (
        <TranslatableRow name="label" label={isStep ? t('props.stepTitle', 'Step title') : t('props.legend', 'Section title')} disabled={disabled} value={element.label} locale={locale} defaultLocale={dl} onChange={(value) => setTextAt(['label'], value, 'label')} />
      )}
      {widget === 'captcha' && <Typography variant="pi" textColor="neutral600">{t('props.captchaHint', 'Shows the Turnstile CAPTCHA here when the server has a Turnstile key.')}</Typography>}
      {isStep && <StepLogic definition={definition} locale={locale} apply={apply} disabled={disabled} index={path[0] as number} steps={steps} />}
      <RuleEditor definition={definition} locale={locale} apply={apply} disabled={disabled} path={path} repeater={repeater} />
    </Flex>
  );
}

/** Skip logic of a step: "when …, go to step X (or submit)". First match wins. */
function StepLogic({ definition, locale, apply, disabled, index, steps }: Common & { index: number; steps: ReturnType<typeof stepsOf> }) {
  const { t } = useT();
  const jumps = steps[index]?.['x-cms']?.next ?? [];
  const later = steps.map((step, at) => ({ step, at })).filter(({ at }) => at > index);
  const targets = [...later.map(({ step, at }) => ({ value: String(step['x-cms']?.id ?? at), label: `${at + 1}. ${translate(step.label, locale, definition.defaultLocale) || String(step['x-cms']?.id)}` })), { value: 'submit', label: t('steps.submit', 'Submit the form') }];
  const save = (next: typeof jumps) => apply((d) => setStepNext(d, index, next));
  return (
    <Flex direction="column" alignItems="stretch" gap={2}>
      <Typography variant="sigma" textColor="neutral600">{t('steps.skip', 'Skip logic (after this step)')}</Typography>
      {jumps.map((jump, at) => (
        <Box key={at} padding={2} background="neutral100" hasRadius>
          <ConditionEditor definition={definition} locale={locale} disabled={disabled} value={jump.when} onChange={(when) => (when ? save(jumps.map((item, i) => (i === at ? { ...item, when } : item))) : undefined)} />
          <Flex gap={2} alignItems="flex-end" paddingTop={2}>
            <Box flex="1">
              <SelectRow name={`goto-${at}`} label={t('steps.goto', 'Then go to')} disabled={disabled} value={jump.goto} onChange={(goto) => save(jumps.map((item, i) => (i === at ? { ...item, goto } : item)))} options={targets} />
            </Box>
            {!disabled && (
              <Button variant="danger-light" size="S" startIcon={<Trash />} onClick={() => save(jumps.filter((_item, i) => i !== at))}>
                {t('steps.removeJump', 'Remove')}
              </Button>
            )}
          </Flex>
        </Box>
      ))}
      {!disabled && (
        <Box>
          <Button
            variant="tertiary"
            size="S"
            startIcon={<Plus />}
            disabled={listFields(definition).length === 0}
            onClick={() => {
              const first = listFields(definition).find((field) => !field.parent && field.type !== 'repeater');
              if (!first) return;
              save([...jumps, { when: { scope: `#/properties/${first.name}`, schema: { not: { enum: ['', null, []] } }, failWhenUndefined: true } as Condition, goto: targets[0].value }]);
            }}
          >
            {t('steps.addJump', 'Add a jump')}
          </Button>
        </Box>
      )}
      <Typography variant="pi" textColor="neutral600">{t('steps.hint', 'Without a matching jump, the next step follows. Only later steps can be targets.')}</Typography>
    </Flex>
  );
}

export { own };
