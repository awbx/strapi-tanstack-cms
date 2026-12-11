/**
 * Builds a condition with rows (field, operator, value) joined by "all" or
 * "any"; compiled by the @cms/forms helpers (`condition`, `allOf`, `anyOf`).
 * A condition the rows cannot show (written in the JSON tab) is kept and
 * shown as JSON.
 */
import * as React from 'react';

import { Box, Button, Field, Flex, IconButton, SingleSelect, SingleSelectOption, TextInput, Typography } from '@strapi/design-system';
import { Plus, Trash } from '@strapi/icons';

import { translate, type Condition, type ConditionOperator, type DataFieldType, type FormDefinition } from '@cms/forms';

import { conditionFields, fromModel, needsValue, operatorsFor, toModel, valueOptions, type ConditionModel } from '../lib/logic';
import { useT, type Translate } from '../utils/i18n';

export const operatorLabel = (t: Translate, operator: ConditionOperator) =>
  ({
    equals: t('logic.equals', 'is'),
    notEquals: t('logic.notEquals', 'is not'),
    in: t('logic.in', 'is one of'),
    contains: t('logic.contains', 'includes'),
    greaterThan: t('logic.greaterThan', 'is more than'),
    lessThan: t('logic.lessThan', 'is less than'),
    answered: t('logic.answered', 'is answered'),
    notAnswered: t('logic.notAnswered', 'is not answered'),
    isTrue: t('logic.isTrue', 'is yes / checked'),
    isFalse: t('logic.isFalse', 'is no / not checked'),
  })[operator];

interface Props {
  definition: FormDefinition;
  value: Condition | undefined;
  onChange: (condition: Condition | undefined) => void;
  /** Inside a repeatable group: its data path (conditions there use the item's fields). */
  repeater?: string;
  /** Fields that cannot be tested (the element itself). */
  exclude?: string[];
  locale: string;
  label?: string;
  disabled?: boolean;
}

export function ConditionEditor({ definition, value, onChange, repeater, exclude = [], locale, label, disabled }: Props) {
  const { t } = useT();
  const fields = conditionFields(definition, repeater).filter((field) => !exclude.includes(field.info.path));
  const [model, setModel] = React.useState<ConditionModel | null>(() => toModel(value));
  // What this editor last sent: rows still being filled in compile to nothing, and must not be reset by it.
  const emitted = React.useRef(JSON.stringify(value ?? null));
  // Follow outside changes (undo, the JSON tab).
  React.useEffect(() => {
    const text = JSON.stringify(value ?? null);
    if (text === emitted.current) return;
    emitted.current = text;
    setModel(toModel(value));
  }, [value]);

  if (!model) {
    return (
      <Box>
        <Typography variant="pi" textColor="neutral600">{t('logic.custom', 'A custom condition (edit it in the JSON tab):')}</Typography>
        <Box tag="pre" padding={2} background="neutral100" hasRadius style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
          {JSON.stringify(value, null, 2)}
        </Box>
        {!disabled && (
          <Button variant="tertiary" size="S" onClick={() => onChange(undefined)}>
            {t('logic.clear', 'Remove the condition')}
          </Button>
        )}
      </Box>
    );
  }

  const types = Object.fromEntries(fields.map((field) => [field.path, field.info.type])) as Record<string, DataFieldType>;
  const update = (next: ConditionModel) => {
    setModel(next);
    const compiled = fromModel(next, types);
    emitted.current = JSON.stringify(compiled ?? null);
    onChange(compiled);
  };
  const fieldLabel = (path: string) => {
    const info = fields.find((field) => field.path === path)?.info;
    return info ? translate(info.schema.title, locale, definition.defaultLocale) || info.name : path;
  };

  return (
    <Flex direction="column" alignItems="stretch" gap={2} role="group" aria-label={label ?? t('logic.condition', 'Condition')}>
      {label && <Typography variant="sigma" textColor="neutral600">{label}</Typography>}
      {model.rows.length > 1 && (
        <Field.Root name="join">
          <Field.Label>{t('logic.join', 'Match')}</Field.Label>
          <SingleSelect disabled={disabled} value={model.join} onChange={(join: string | number) => update({ ...model, join: join as 'all' | 'any' })}>
            <SingleSelectOption value="all">{t('logic.all', 'all of these')}</SingleSelectOption>
            <SingleSelectOption value="any">{t('logic.any', 'any of these')}</SingleSelectOption>
          </SingleSelect>
        </Field.Root>
      )}
      {model.rows.map((row, index) => {
        const info = fields.find((field) => field.path === row.field)?.info;
        const operators = operatorsFor(info?.type);
        const options = valueOptions(definition, info, locale);
        const setRow = (patch: Partial<typeof row>) => update({ ...model, rows: model.rows.map((item, at) => (at === index ? { ...item, ...patch } : item)) });
        return (
          <Flex key={index} gap={1} alignItems="flex-end" wrap="wrap" padding={2} background="neutral100" hasRadius>
            <Box flex="1 1 140px">
              <Field.Root name={`field-${index}`}>
                <Field.Label>{t('logic.field', 'Field')}</Field.Label>
                <SingleSelect disabled={disabled} value={row.field} placeholder={t('logic.pickField', 'Choose a field')} onChange={(field: string | number) => setRow({ field: String(field), operator: operatorsFor(types[String(field)])[0], value: undefined })}>
                  {fields.map((field) => (
                    <SingleSelectOption key={field.path} value={field.path}>{fieldLabel(field.path)}</SingleSelectOption>
                  ))}
                </SingleSelect>
              </Field.Root>
            </Box>
            <Box flex="1 1 120px">
              <Field.Root name={`operator-${index}`}>
                <Field.Label>{t('logic.operator', 'Test')}</Field.Label>
                <SingleSelect disabled={disabled} value={row.operator} onChange={(operator: string | number) => setRow({ operator: operator as ConditionOperator })}>
                  {operators.map((operator) => (
                    <SingleSelectOption key={operator} value={operator}>{operatorLabel(t, operator)}</SingleSelectOption>
                  ))}
                </SingleSelect>
              </Field.Root>
            </Box>
            {needsValue(row.operator) && (
              <Box flex="1 1 120px">
                <Field.Root name={`value-${index}`} hint={row.operator === 'in' && !options.length ? t('logic.commaSeparated', 'Separate values with commas') : undefined}>
                  <Field.Label>{t('logic.value', 'Value')}</Field.Label>
                  {options.length && row.operator !== 'in' ? (
                    <SingleSelect disabled={disabled} value={String(row.value ?? '')} onChange={(next: string | number) => setRow({ value: String(next) })}>
                      {options.map((option) => (
                        <SingleSelectOption key={option.value} value={option.value}>{option.label}</SingleSelectOption>
                      ))}
                    </SingleSelect>
                  ) : (
                    <TextInput
                      disabled={disabled}
                      value={Array.isArray(row.value) ? row.value.join(', ') : String(row.value ?? '')}
                      onChange={(event: React.ChangeEvent<HTMLInputElement>) => setRow({ value: event.target.value })}
                    />
                  )}
                  <Field.Hint />
                </Field.Root>
              </Box>
            )}
            {!disabled && <IconButton label={t('logic.removeRow', 'Remove this test')} variant="ghost" onClick={() => update({ ...model, rows: model.rows.filter((_item, at) => at !== index) })}><Trash /></IconButton>}
          </Flex>
        );
      })}
      {!disabled && (
        <Box>
          <Button variant="tertiary" size="S" startIcon={<Plus />} disabled={fields.length === 0} onClick={() => update({ ...model, rows: [...model.rows, { field: fields[0]?.path ?? '', operator: operatorsFor(fields[0]?.info.type)[0] }] })}>
            {model.rows.length ? t('logic.addRow', 'And another test') : t('logic.addFirst', 'Add a condition')}
          </Button>
        </Box>
      )}
    </Flex>
  );
}
