/**
 * The Logic tab: every condition of the form in one table (visibility
 * rules, "also required when", skip logic of steps, calculated values),
 * each in words, with edit (the same editors as the property panel, in a
 * modal) and delete. "Add a rule" picks a field or an element first.
 * Lazy-loaded with the builder's other tabs.
 */
import * as React from 'react';

import { Badge, Box, Button, EmptyStateLayout, Field, Flex, IconButton, Modal, SingleSelect, SingleSelectOption, Table, Tbody, Td, Th, Thead, Tr, Typography, VisuallyHidden } from '@strapi/design-system';
import { Pencil, Plus, Trash } from '@strapi/icons';
import { EmptyDocuments } from '@strapi/icons/symbols';

import { elementAt, listFields, setRequiredWhen, setRule, setStepNext, stepsOf, translate, type Condition, type ElementPath, type FormDefinition } from '@cms/forms';

import { ConditionEditor, operatorLabel } from '../components/ConditionEditor';
import { conditionFields, logicEntries, toModel, valueOptions, type LogicEntry } from '../lib/logic';
import { flatten, samePath } from '../lib/tree';
import { useT, type Translate } from '../utils/i18n';
import { rowLabel } from './Canvas';
import { TypeIcon } from './icons';
import { FormulaEditor, RuleEditor, StepLogic } from './Properties';
import { useApply, useBuilder, useEditor } from './store';

const kindLabel = (t: Translate, entry: LogicEntry) =>
  entry.kind === 'rule'
    ? ({ SHOW: t('logic.kind.show', 'Shown when'), HIDE: t('logic.kind.hide', 'Hidden when'), ENABLE: t('logic.kind.enable', 'Editable when'), DISABLE: t('logic.kind.disable', 'Read-only when') } as const)[entry.effect ?? 'SHOW']
    : entry.kind === 'requiredWhen'
      ? t('logic.kind.requiredWhen', 'Required when')
      : entry.kind === 'skip'
        ? t('logic.kind.skip', 'Skip logic')
        : t('logic.kind.formula', 'Calculated');

/** A condition in words: "Need a callback? is yes / checked and …". */
export function describeCondition(t: Translate, definition: FormDefinition, condition: Condition | undefined, locale: string, repeater?: string): string {
  if (!condition) return '—';
  const model = toModel(condition);
  if (!model || model.rows.length === 0) return t('logic.customShort', 'A custom condition (JSON)');
  const fields = conditionFields(definition, repeater);
  const parts = model.rows.map((row) => {
    const info = fields.find((field) => field.path === row.field)?.info;
    const label = info ? translate(info.schema.title, locale, definition.defaultLocale) || info.name : row.field;
    const options = valueOptions(definition, info, locale);
    const values = (Array.isArray(row.value) ? row.value : row.value === undefined ? [] : [row.value]).map((value) => options.find((option) => option.value === String(value))?.label ?? String(value));
    return `${label} ${operatorLabel(t, row.operator)}${values.length ? ` ${values.join(', ')}` : ''}`;
  });
  return parts.join(model.join === 'all' ? ` ${t('logic.and', 'and')} ` : ` ${t('logic.or', 'or')} `);
}

/** What an entry is about: the field's or element's label. */
function subject(definition: FormDefinition, entry: LogicEntry, locale: string) {
  const row = flatten(definition).find((candidate) => candidate.kind !== 'end' && samePath(candidate.path, entry.elementPath));
  if (row) return { type: row.type, label: rowLabel(definition, row, locale) || entry.fieldPath || '' };
  const field = entry.fieldPath ? listFields(definition).find((candidate) => candidate.path === entry.fieldPath) : undefined;
  return { type: field?.type ?? ('calculated' as const), label: (field && translate(field.schema.title, locale, definition.defaultLocale)) || entry.fieldPath || '' };
}

type Editing = { entry: LogicEntry } | { pick: true } | null;

export default function LogicTab() {
  const { t } = useT();
  const apply = useApply();
  const { locale, disabled } = useEditor();
  const definition = useBuilder((state) => state.definition);
  const entries = React.useMemo(() => logicEntries(definition), [definition]);
  const [editing, setEditing] = React.useState<Editing>(null);

  const remove = (entry: LogicEntry) => {
    if (entry.kind === 'rule') apply((d) => setRule(d, entry.elementPath, undefined));
    else if (entry.kind === 'requiredWhen') apply((d) => setRequiredWhen(d, entry.elementPath, undefined));
    else if (entry.kind === 'skip') apply((d) => setStepNext(d, entry.elementPath[0] as number, []));
  };

  const detail = (entry: LogicEntry) => {
    if (entry.kind === 'skip') {
      const steps = stepsOf(definition.uischema);
      const step = steps[entry.elementPath[0] as number];
      const stepName = (id: string) => {
        const index = steps.findIndex((candidate, at) => String(candidate['x-cms']?.id ?? at) === id);
        return index < 0 ? id : `${index + 1}. ${translate(steps[index].label, locale, definition.defaultLocale) || id}`;
      };
      return (step?.['x-cms']?.next ?? []).map((jump) => `${describeCondition(t, definition, jump.when, locale)} → ${jump.goto === 'submit' ? t('steps.submit', 'Submit the form') : stepName(jump.goto)}`).join(' · ');
    }
    if (entry.kind === 'formula') return entry.formula || '—';
    return describeCondition(t, definition, entry.condition, locale, entry.repeater);
  };

  return (
    <Flex direction="column" alignItems="stretch" gap={4} data-testid="logic-tab">
      <Flex justifyContent="space-between" gap={4} wrap="wrap">
        <Typography variant="omega" textColor="neutral600">
          {t('logic.tabHint', 'Every condition of the form: when fields show, become required, which step comes next, and the calculated values.')}
        </Typography>
        {!disabled && (
          <Button startIcon={<Plus />} variant="secondary" onClick={() => setEditing({ pick: true })} disabled={listFields(definition).length === 0}>
            {t('logic.add', 'Add a rule')}
          </Button>
        )}
      </Flex>
      {entries.length === 0 ? (
        <EmptyStateLayout
          icon={<EmptyDocuments width="16rem" />}
          content={t('logic.empty', 'No conditions yet: every field is always shown.')}
          hasRadius
          shadow="tableShadow"
          action={
            !disabled && listFields(definition).length > 0 ? (
              <Button startIcon={<Plus />} variant="secondary" onClick={() => setEditing({ pick: true })}>
                {t('logic.add', 'Add a rule')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Box background="neutral0" hasRadius shadow="tableShadow">
          <Table colCount={4} rowCount={entries.length + 1}>
            <Thead>
              <Tr>
                <Th><Typography variant="sigma" textColor="neutral600">{t('logic.colField', 'Field')}</Typography></Th>
                <Th><Typography variant="sigma" textColor="neutral600">{t('logic.colKind', 'Logic')}</Typography></Th>
                <Th><Typography variant="sigma" textColor="neutral600">{t('logic.colRule', 'Rule')}</Typography></Th>
                <Th><VisuallyHidden>{t('logic.colActions', 'Actions')}</VisuallyHidden></Th>
              </Tr>
            </Thead>
            <Tbody>
              {entries.map((entry) => {
                const about = subject(definition, entry, locale);
                return (
                  <Tr key={`${entry.kind}:${entry.elementPath.join('/')}:${entry.fieldPath ?? ''}`}>
                    <Td>
                      <Flex gap={3}>
                        <TypeIcon type={about.type} size="2.4rem" />
                        <Typography fontWeight="bold" textColor="neutral800" ellipsis>{about.label || '—'}</Typography>
                      </Flex>
                    </Td>
                    <Td><Badge>{kindLabel(t, entry)}</Badge></Td>
                    <Td style={{ whiteSpace: 'normal' }}><Typography textColor="neutral800">{detail(entry)}</Typography></Td>
                    <Td>
                      {!disabled && (
                        <Flex gap={1} justifyContent="flex-end">
                          <IconButton variant="ghost" label={t('logic.edit', 'Edit the logic of {label}', { label: about.label })} onClick={() => setEditing({ entry })}><Pencil /></IconButton>
                          {entry.kind !== 'formula' && (
                            <IconButton variant="ghost" label={t('logic.remove', 'Remove the logic of {label}', { label: about.label })} onClick={() => remove(entry)}><Trash /></IconButton>
                          )}
                        </Flex>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        </Box>
      )}
      <LogicModal editing={editing} onClose={() => setEditing(null)} />
    </Flex>
  );
}

/** Edits one entry, or picks a field / element to add a rule to. */
function LogicModal({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { t } = useT();
  const apply = useApply();
  const { locale, disabled } = useEditor();
  const definition = useBuilder((state) => state.definition);
  const [target, setTarget] = React.useState<string>('');
  React.useEffect(() => setTarget(''), [editing]);
  const rows = flatten(definition).filter((row) => row.kind !== 'end');
  const common = { definition, locale, apply, disabled };

  let body: React.ReactNode = null;
  if (editing && 'entry' in editing) {
    const { entry } = editing;
    const field = entry.fieldPath ? listFields(definition).find((candidate) => candidate.path === entry.fieldPath) : undefined;
    if (entry.kind === 'rule') body = <RuleEditor {...common} path={entry.elementPath} repeater={entry.repeater} exclude={entry.fieldPath ? [entry.fieldPath] : []} />;
    else if (entry.kind === 'requiredWhen')
      body = (
        <ConditionEditor
          label={t('props.requiredWhen', 'Also required when')}
          definition={definition}
          locale={locale}
          disabled={disabled}
          repeater={entry.repeater}
          exclude={entry.fieldPath ? [entry.fieldPath] : []}
          value={elementAt(definition.uischema, entry.elementPath)?.['x-cms']?.requiredWhen as Condition | undefined}
          onChange={(condition) => apply((d) => setRequiredWhen(d, entry.elementPath, condition))}
        />
      );
    else if (entry.kind === 'skip') body = <StepLogic {...common} index={entry.elementPath[0] as number} steps={stepsOf(definition.uischema)} />;
    else if (field) body = <FormulaEditor definition={definition} field={field} apply={apply} disabled={disabled} />;
  } else if (editing) {
    const picked = rows.find((row) => row.id === target);
    body = (
      <Flex direction="column" alignItems="stretch" gap={4}>
        <Field.Root name="logic-target">
          <Field.Label>{t('logic.target', 'Field or element')}</Field.Label>
          <SingleSelect value={target} placeholder={t('logic.pickTarget', 'Choose what the rule applies to')} onChange={(value: string | number) => setTarget(String(value))}>
            {rows.map((row) => (
              <SingleSelectOption key={row.id} value={row.id}>
                {`${'— '.repeat(row.depth)}${rowLabel(definition, row, locale) || row.fieldPath || row.type}`}
              </SingleSelectOption>
            ))}
          </SingleSelect>
        </Field.Root>
        {picked && <RuleEditor {...common} path={picked.path as ElementPath} repeater={repeaterOf(definition, picked.path)} exclude={picked.fieldPath ? [picked.fieldPath] : []} />}
      </Flex>
    );
  }

  return (
    <Modal.Root open={editing !== null} onOpenChange={(open: boolean) => !open && onClose()}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{editing && 'entry' in editing ? t('logic.editTitle', 'Edit the logic') : t('logic.add', 'Add a rule')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>{body}</Modal.Body>
        <Modal.Footer>
          <Typography variant="pi" textColor="neutral600">{t('logic.applied', 'Changes apply at once and can be undone.')}</Typography>
          <Button onClick={onClose}>{t('logic.done', 'Done')}</Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}

/** Inside a repeatable group: the group's data path (its conditions test the item's fields). */
function repeaterOf(definition: FormDefinition, path: ElementPath): string | undefined {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    if (path[index] === 'detail') {
      const scope = (elementAt(definition.uischema, path.slice(0, index)) as { scope?: string } | undefined)?.scope;
      return scope ? scope.replace(/^#\/properties\//, '').replace(/\/properties\//g, '.') : undefined;
    }
  }
  return undefined;
}
