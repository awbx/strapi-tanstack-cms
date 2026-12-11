/**
 * The right-hand panel of the builder, like the Content Manager's side
 * panels: the selected field's settings in the CTB's tabs (Basic settings,
 * Validation, Advanced, Conditions), an element's settings, or the whole
 * form's when nothing is selected.
 *
 * A side panel rather than the CTB's "Edit field" modal: here every edit
 * applies at once (autosaved, undoable, previewed), there is no "Finish"
 * step to stage changes behind, and the canvas stays visible so conditions
 * and order can be checked while editing.
 */
import * as React from 'react';

import { Badge, Field, Flex, IconButton, SingleSelect, SingleSelectOption, Tabs, TextInput, Typography } from '@strapi/design-system';
import { Cross } from '@strapi/icons';

import { listFields, type FormDefinition } from '@cms/forms';

import type { Change } from '../lib/history';
import { markKey } from '../lib/marks';
import { typeName, type PaletteType } from '../lib/palette';
import { flatten, samePath } from '../lib/tree';
import { useT } from '../utils/i18n';
import { TypeIcon } from './icons';
import { ElementProperties, FieldProperties, type FieldSection } from './Properties';
import { useApply, useBuilder, useBuilderStore, useCheck, useEditor } from './store';

export const PANEL_TITLE_ID = 'forms-builder-panel-title';

export function PropertiesPanel() {
  const { t, locale: adminLocale } = useT();
  const store = useBuilderStore();
  const apply = useApply();
  const { locale, disabled } = useEditor();
  const definition = useBuilder((state) => state.definition);
  const selection = useBuilder((state) => state.selection);
  const { marks } = useCheck();
  const [section, setSection] = React.useState<FieldSection>('basic');

  const field = selection?.kind === 'field' ? listFields(definition).find((candidate) => candidate.path === selection.path) : undefined;
  const row = selection?.kind === 'element' && selection.path.length ? flatten(definition).find((candidate) => candidate.kind !== 'end' && samePath(candidate.path, selection.path)) : undefined;
  const type: PaletteType | undefined = field?.type ?? row?.type;
  const errors = marks.errors.get(markKey(selection)) ?? 0;
  const deselect = () => store.dispatch({ type: 'select', selection: null });

  return (
    <Flex
      tag="aside"
      aria-labelledby={PANEL_TITLE_ID}
      direction="column"
      alignItems="stretch"
      gap={4}
      background="neutral0"
      hasRadius
      shadow="tableShadow"
      borderColor="neutral150"
      padding={4}
      data-testid="properties-panel"
    >
      <Flex justifyContent="space-between" alignItems="flex-start" gap={2}>
        <Flex gap={3} minWidth={0}>
          {type && <TypeIcon type={type} />}
          <Flex direction="column" alignItems="flex-start" minWidth={0}>
            <Typography id={PANEL_TITLE_ID} tag="h2" variant="sigma" textColor="neutral600" textTransform="uppercase" tabIndex={-1}>
              {type ? typeName(type, adminLocale) : t('formProps.title', 'The whole form')}
            </Typography>
            {field && (
              <Typography variant="pi" textColor="neutral600" ellipsis>
                {field.path}
              </Typography>
            )}
          </Flex>
        </Flex>
        <Flex gap={1}>
          {errors > 0 && <Badge variant="danger">{t('builder.errors', '{n} error(s)', { n: errors })}</Badge>}
          {selection && (
            <IconButton variant="ghost" label={t('builder.deselect', 'Close the field settings')} onClick={deselect}>
              <Cross />
            </IconButton>
          )}
        </Flex>
      </Flex>
      {field ? (
        <Tabs.Root variant="simple" value={section} onValueChange={(value: string) => setSection(value as FieldSection)}>
          <Tabs.List aria-label={t('props.sections', 'Field settings')}>
            <Tabs.Trigger value="basic">{t('props.basic', 'Basic')}</Tabs.Trigger>
            <Tabs.Trigger value="validation">{t('props.validation', 'Validation')}</Tabs.Trigger>
            <Tabs.Trigger value="conditions">{t('props.logic', 'Conditions')}</Tabs.Trigger>
          </Tabs.List>
          {(['basic', 'validation', 'conditions'] as const).map((value) => (
            <Tabs.Content key={value} value={value}>
              <Flex direction="column" alignItems="stretch" paddingTop={4}>
                {section === value && (
                  <FieldSettings
                    key={field.path}
                    definition={definition}
                    locale={locale}
                    apply={apply}
                    disabled={disabled}
                    fieldPath={field.path}
                    section={value}
                    onRenamed={(path) => store.dispatch({ type: 'select', selection: { kind: 'field', path } })}
                  />
                )}
              </Flex>
            </Tabs.Content>
          ))}
        </Tabs.Root>
      ) : selection?.kind === 'element' && selection.path.length ? (
        <ElementProperties key={selection.path.join('/')} definition={definition} locale={locale} apply={apply} disabled={disabled} path={selection.path} />
      ) : (
        <FormProperties definition={definition} locale={locale} apply={apply} disabled={disabled} />
      )}
    </Flex>
  );
}

/** A tab of the field's settings; Basic ends with the Advanced settings (default value, prefill). */
function FieldSettings(props: React.ComponentProps<typeof FieldProperties>) {
  if (props.section !== 'basic') return <FieldProperties {...props} />;
  return (
    <Flex direction="column" alignItems="stretch" gap={6}>
      <FieldProperties {...props} />
      <FieldProperties {...props} section="advanced" />
    </Flex>
  );
}

/** Form-wide texts shown when nothing is selected: buttons and progress. */
function FormProperties({ definition, locale, apply, disabled }: { definition: FormDefinition; locale: string; apply: (change: Change, coalesce?: string) => void; disabled: boolean }) {
  const { t } = useT();
  const settings = definition.settings ?? {};
  const setLabel = (key: 'submitLabel' | 'nextLabel' | 'previousLabel', value: string) =>
    apply((d) => {
      const current = d.settings?.[key];
      const map = typeof current === 'string' ? { [d.defaultLocale]: current } : { ...(current ?? {}) };
      if (value) map[locale] = value;
      else delete map[locale];
      const next = { ...(d.settings ?? {}), [key]: map };
      if (!Object.keys(map).length) delete next[key];
      return { ...d, settings: next };
    }, `${key}:${locale}`);
  const text = (key: 'submitLabel' | 'nextLabel' | 'previousLabel') => {
    const value = settings[key];
    return typeof value === 'string' ? (locale === definition.defaultLocale ? value : '') : (value?.[locale] ?? '');
  };
  return (
    <Flex direction="column" alignItems="stretch" gap={4} data-testid="form-properties">
      <Typography variant="pi" textColor="neutral600">{t('formProps.hint', 'Select a field or an element on the left to edit it.')}</Typography>
      {(['submitLabel', 'nextLabel', 'previousLabel'] as const).map((key) => (
        <Field.Root key={key} name={key}>
          <Field.Label>{{ submitLabel: t('formProps.submit', 'Submit button'), nextLabel: t('formProps.next', '“Next” button (steps)'), previousLabel: t('formProps.previous', '“Back” button (steps)') }[key]}</Field.Label>
          <TextInput disabled={disabled} value={text(key)} placeholder={{ submitLabel: 'Submit / Envoyer', nextLabel: 'Next / Suivant', previousLabel: 'Back / Retour' }[key]} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setLabel(key, event.target.value)} />
        </Field.Root>
      ))}
      <Field.Root name="progress">
        <Field.Label>{t('formProps.progress', 'Progress (multi-step forms)')}</Field.Label>
        <SingleSelect disabled={disabled} value={settings.progress ?? 'steps'} onChange={(progress: string | number) => apply((d) => ({ ...d, settings: { ...(d.settings ?? {}), progress: progress as 'steps' | 'bar' | 'none' } }))}>
          <SingleSelectOption value="steps">{t('formProps.progressSteps', 'Step markers')}</SingleSelectOption>
          <SingleSelectOption value="bar">{t('formProps.progressBar', 'Progress bar')}</SingleSelectOption>
          <SingleSelectOption value="none">{t('formProps.progressNone', 'None')}</SingleSelectOption>
        </SingleSelect>
      </Field.Root>
      <Field.Root name="resume" hint={t('formProps.resumeHint', 'Answers are kept in the visitor’s browser until they submit.')}>
        <Field.Label>{t('formProps.resume', 'Resume after a reload')}</Field.Label>
        <SingleSelect disabled={disabled} value={settings.resume === false ? 'no' : 'yes'} onChange={(value: string | number) => apply((d) => ({ ...d, settings: { ...(d.settings ?? {}), resume: value === 'yes' } }))}>
          <SingleSelectOption value="yes">{t('inputs.on', 'Yes')}</SingleSelectOption>
          <SingleSelectOption value="no">{t('inputs.off', 'No')}</SingleSelectOption>
        </SingleSelect>
        <Field.Hint />
      </Field.Root>
    </Flex>
  );
}
