/**
 * The submissions table's tools: the column chooser (show / hide, move up /
 * down; kept per user and form) and the per-field filters (an input per
 * field type, `answers[path]=value`).
 */
import * as React from 'react';

import { Box, Button, Checkbox, Field, Flex, IconButton, Modal, SingleSelect, SingleSelectOption, TextInput, Typography } from '@strapi/design-system';
import { ArrowDown, ArrowUp } from '@strapi/icons';

import { filterInput, type Column, type ColumnPrefs, type TableField, type TableQuery, moveColumn, toggleColumn } from '../lib/table';
import { useT, type Translate } from '../utils/i18n';

export const columnLabel = (t: Translate, column: Column) =>
  column.kind === 'fixed'
    ? t(`column.${column.id}`, column.label)
    : `${column.label}${column.removed ? ` ${t('column.removed', '(removed)')}` : ''}`;

export function ColumnsDialog({ open, onOpenChange, columns, onChange }: { open: boolean; onOpenChange: (open: boolean) => void; columns: Array<Column & { visible: boolean }>; onChange: (prefs: ColumnPrefs) => void }) {
  const { t } = useT();
  return (
    <Modal.Root open={open} onOpenChange={onOpenChange}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{t('columns.title', 'Columns')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Typography variant="pi" textColor="neutral600">{t('columns.hint', 'Your choice is kept for this form on this browser.')}</Typography>
          <Flex tag="ul" direction="column" alignItems="stretch" gap={1} paddingTop={3} style={{ listStyle: 'none', padding: 0 }}>
            {columns.map((column, index) => (
              <Flex tag="li" key={column.id} gap={2} justifyContent="space-between">
                <Checkbox checked={column.visible} onCheckedChange={() => onChange(toggleColumn(columns, column.id))}>
                  {columnLabel(t, column)}
                </Checkbox>
                <Flex gap={1}>
                  <IconButton label={t('columns.up', 'Move {name} up', { name: column.label })} variant="ghost" size="S" disabled={index === 0} onClick={() => onChange(moveColumn(columns, column.id, -1))}>
                    <ArrowUp />
                  </IconButton>
                  <IconButton label={t('columns.down', 'Move {name} down', { name: column.label })} variant="ghost" size="S" disabled={index === columns.length - 1} onClick={() => onChange(moveColumn(columns, column.id, 1))}>
                    <ArrowDown />
                  </IconButton>
                </Flex>
              </Flex>
            ))}
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="tertiary" onClick={() => onChange({ order: [], hidden: [], shown: [] })}>{t('columns.reset', 'Default columns')}</Button>
          <Modal.Close>
            <Button>{t('common.done', 'Done')}</Button>
          </Modal.Close>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}

function FieldFilter({ field, value, onChange }: { field: TableField; value: string; onChange: (value: string) => void }) {
  const { t } = useT();
  const kind = filterInput(field);
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const label = field.label + (field.removed ? ` ${t('column.removed', '(removed)')}` : '');
  if (kind === 'options' || kind === 'boolean') {
    const options = kind === 'boolean' ? [{ value: 'true', label: t('filters.yes', 'Yes') }, { value: 'false', label: t('filters.no', 'No') }] : field.options ?? [];
    return (
      <Field.Root name={`filter-${field.path}`}>
        <Field.Label>{label}</Field.Label>
        <SingleSelect value={value} placeholder={t('filters.any', 'Any')} onChange={(next: string | number) => onChange(String(next))} onClear={value ? () => onChange('') : undefined}>
          {options.map((option) => (
            <SingleSelectOption key={option.value} value={option.value}>{option.label}</SingleSelectOption>
          ))}
        </SingleSelect>
      </Field.Root>
    );
  }
  return (
    <Field.Root name={`filter-${field.path}`} hint={kind === 'text' ? t('filters.exact', 'Exact answer') : undefined}>
      <Field.Label>{label}</Field.Label>
      <TextInput
        type={kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text'}
        value={draft}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onChange(draft)}
        onKeyDown={(event: React.KeyboardEvent) => event.key === 'Enter' && onChange(draft)}
      />
      <Field.Hint />
    </Field.Root>
  );
}

export function FieldFilters({ fields, query, onChange }: { fields: TableField[]; query: TableQuery; onChange: (path: string, value: string) => void }) {
  const { t } = useT();
  const filterable = fields.filter((field) => filterInput(field) !== 'none');
  if (!filterable.length) return <Typography textColor="neutral600">{t('filters.none', 'No field can be filtered.')}</Typography>;
  return (
    <Flex gap={3} wrap="wrap" alignItems="flex-start" data-testid="field-filters">
      {filterable.map((field) => (
        <Box key={field.path} style={{ flex: '0 1 220px' }}>
          <FieldFilter field={field} value={query.answers?.[field.path] ?? ''} onChange={(value) => onChange(field.path, value)} />
        </Box>
      ))}
    </Flex>
  );
}
