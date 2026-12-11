/**
 * The submissions filters, as the Content Manager's: a "Filters" button
 * opening a popover (field, condition, value, "Add filter") and the
 * applied filters as tags after it (a click removes one). Filters are the
 * list route's own parameters (status, language, assignee, version,
 * received from / to, `answers[path]`), filtered on the server.
 */
import * as React from 'react';

import { Box, Button, Flex, Popover, SingleSelect, SingleSelectOption, Tag, TextInput } from '@strapi/design-system';
import { Cross, Filter, Plus } from '@strapi/icons';

import { SUBMISSION_STATUSES } from '../../../shared/constants';
import type { Assignee } from '../api';
import { filterInput, withAnswerFilter, withoutFilter, type TableField, type TableQuery } from '../lib/table';
import { useT, type Translate } from '../utils/i18n';

type Input = 'select' | 'text' | 'number' | 'date';

interface FilterOption {
  id: string;
  label: string;
  /** Conditions: each sets one key of the query (`answers.<path>` for an answer). */
  operators: Array<{ key: string; label: string }>;
  input: Input;
  options?: Array<{ value: string; label: string }>;
}

interface Props {
  query: TableQuery;
  fields: TableField[];
  locales: string[];
  version: number;
  assignees: Assignee[];
  onChange: (query: TableQuery) => void;
}

function filterOptions(t: Translate, { fields, locales, version, assignees }: Omit<Props, 'query' | 'onChange'>): FilterOption[] {
  const is = (key: string) => [{ key, label: t('filters.is', 'is') }];
  const options: FilterOption[] = [
    {
      id: 'submissionStatus',
      label: t('filters.status', 'Status'),
      operators: is('submissionStatus'),
      input: 'select',
      options: [...SUBMISSION_STATUSES.map((status) => ({ value: status, label: t(`submission.${status}`, status) })), { value: 'all', label: t('filters.allStatuses', 'all, spam included') }],
    },
    {
      id: 'received',
      label: t('column.createdAt', 'Received'),
      operators: [
        { key: 'from', label: t('filters.onOrAfter', 'on or after') },
        { key: 'to', label: t('filters.onOrBefore', 'on or before') },
      ],
      input: 'date',
    },
    {
      id: 'assignee',
      label: t('filters.assignee', 'Assigned to'),
      operators: is('assignee'),
      input: 'select',
      options: [{ value: 'me', label: t('filters.me', 'me') }, { value: 'none', label: t('detail.nobody', 'Nobody') }, ...assignees.map((user) => ({ value: String(user.id), label: user.name }))],
    },
  ];
  if (locales.length > 1) options.push({ id: 'language', label: t('filters.language', 'Language'), operators: is('language'), input: 'select', options: locales.map((code) => ({ value: code, label: code.toUpperCase() })) });
  if (version > 1) options.push({ id: 'version', label: t('filters.version', 'Version'), operators: is('version'), input: 'select', options: Array.from({ length: version }, (_, index) => ({ value: String(version - index), label: `v${version - index}` })) });
  for (const field of fields) {
    const kind = filterInput(field);
    if (kind === 'none') continue;
    const label = field.label + (field.removed ? ` ${t('column.removed', '(removed)')}` : '');
    const key = `answers.${field.path}`;
    if (kind === 'options') options.push({ id: key, label, operators: is(key), input: 'select', options: field.options });
    else if (kind === 'boolean') options.push({ id: key, label, operators: is(key), input: 'select', options: [{ value: 'true', label: t('filters.yes', 'Yes') }, { value: 'false', label: t('filters.no', 'No') }] });
    else options.push({ id: key, label, operators: is(key), input: kind });
  }
  return options;
}

/** The query with one more filter (`key` as in `activeFilters`). */
function withFilter(query: TableQuery, key: string, value: string): TableQuery {
  if (key.startsWith('answers.')) return withAnswerFilter(query, key.slice('answers.'.length), value);
  return { ...query, [key]: value, page: '1' };
}

function FilterForm({ options, onAdd }: { options: FilterOption[]; onAdd: (key: string, value: string) => void }) {
  const { t } = useT();
  const [id, setId] = React.useState(options[0]?.id ?? '');
  const option = options.find((candidate) => candidate.id === id) ?? options[0];
  const [operator, setOperator] = React.useState(option?.operators[0]?.key ?? '');
  const [value, setValue] = React.useState('');
  if (!option) return null;
  const pick = (next: string) => {
    const chosen = options.find((candidate) => candidate.id === next);
    setId(next);
    setOperator(chosen?.operators[0]?.key ?? '');
    setValue('');
  };
  const valueLabel = t('filters.value', 'Value');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (value !== '') onAdd(operator, value);
      }}
    >
      <Flex direction="column" alignItems="stretch" gap={2} style={{ minWidth: 184 }} data-testid="field-filters">
        <SingleSelect aria-label={t('filters.field', 'Select field')} value={option.id} onChange={(next: string | number) => pick(String(next))}>
          {options.map((candidate) => (
            <SingleSelectOption key={candidate.id} value={candidate.id}>
              {candidate.label}
            </SingleSelectOption>
          ))}
        </SingleSelect>
        <SingleSelect aria-label={t('filters.condition', 'Select filter')} value={operator} onChange={(next: string | number) => setOperator(String(next))} disabled={option.operators.length < 2}>
          {option.operators.map((candidate) => (
            <SingleSelectOption key={candidate.key} value={candidate.key}>
              {candidate.label}
            </SingleSelectOption>
          ))}
        </SingleSelect>
        {option.input === 'select' ? (
          <SingleSelect aria-label={valueLabel} placeholder={valueLabel} value={value} onChange={(next: string | number) => setValue(String(next))}>
            {(option.options ?? []).map((candidate) => (
              <SingleSelectOption key={candidate.value} value={candidate.value}>
                {candidate.label}
              </SingleSelectOption>
            ))}
          </SingleSelect>
        ) : (
          <TextInput
            aria-label={valueLabel}
            placeholder={option.input === 'text' ? t('filters.exact', 'Exact answer') : undefined}
            type={option.input}
            value={value}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.target.value)}
          />
        )}
        <Button type="submit" size="L" variant="secondary" startIcon={<Plus />} fullWidth disabled={value === ''}>
          {t('filters.add', 'Add filter')}
        </Button>
      </Flex>
    </form>
  );
}

/** The "Filters" button and its popover. */
export function FiltersTrigger(props: Props) {
  const { t } = useT();
  const [open, setOpen] = React.useState(false);
  const { fields, locales, version, assignees, query, onChange } = props;
  const options = React.useMemo(() => filterOptions(t, { fields, locales, version, assignees }), [t, fields, locales, version, assignees]);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger>
        <Button variant="tertiary" size="S" startIcon={<Filter />}>
          {t('filters.title', 'Filters')}
        </Button>
      </Popover.Trigger>
      <Popover.Content sideOffset={4}>
        <Box padding={3}>
          {open && (
            <FilterForm
              options={options}
              onAdd={(key, value) => {
                onChange(withFilter(query, key, value));
                setOpen(false);
              }}
            />
          )}
        </Box>
      </Popover.Content>
    </Popover.Root>
  );
}

/** The applied filters as tags (a click removes one). */
export function FilterTags({ query, chips, assignees, onChange }: { query: TableQuery; chips: Array<{ key: string; label: string; value: string }>; assignees: Assignee[]; onChange: (query: TableQuery) => void }) {
  const { t } = useT();
  const text = (chip: { key: string; label: string; value: string }) => {
    switch (chip.key) {
      case 'submissionStatus':
        return `${t('filters.status', 'Status')} ${t('filters.is', 'is')} ${chip.value === 'all' ? t('filters.allStatuses', 'all, spam included') : t(`submission.${chip.value}`, chip.value)}`;
      case 'assignee': {
        const name = chip.value === 'me' ? t('filters.me', 'me') : chip.value === 'none' ? t('detail.nobody', 'Nobody') : (assignees.find((user) => String(user.id) === chip.value)?.name ?? chip.value);
        return `${t('filters.assignee', 'Assigned to')} ${t('filters.is', 'is')} ${name}`;
      }
      case 'language':
        return `${t('filters.language', 'Language')} ${t('filters.is', 'is')} ${chip.value.toUpperCase()}`;
      case 'version':
        return `${t('filters.version', 'Version')} ${t('filters.is', 'is')} v${chip.value}`;
      case 'from':
        return `${t('column.createdAt', 'Received')} ${t('filters.onOrAfter', 'on or after')} ${chip.value}`;
      case 'to':
        return `${t('column.createdAt', 'Received')} ${t('filters.onOrBefore', 'on or before')} ${chip.value}`;
      default:
        return `${chip.label} ${t('filters.is', 'is')} ${chip.value}`;
    }
  };
  return (
    <>
      {chips.map((chip) => (
        <Tag key={chip.key} padding={1} icon={<Cross />} onClick={() => onChange(withoutFilter(query, chip.key))} aria-label={t('filters.remove', 'Remove the filter {name}', { name: text(chip) })}>
          {text(chip)}
        </Tag>
      ))}
    </>
  );
}
