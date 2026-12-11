/**
 * The JSON tab: the definition (JSON Schema + UI schema + settings) in a
 * code editor, synced both ways with the visual builder: a valid edit
 * becomes an undoable change; the visual builder's edits rewrite the text
 * unless it holds an edit not yet parsed. The server's definition check
 * (POST /forms/forms/validate) runs on every change: errors and warnings
 * with their JSON pointer and a link to the field or element they are about.
 */
import * as React from 'react';

import { Alert, Box, Button, Flex, JSONInput, Typography } from '@strapi/design-system';
import { useFetchClient } from '@strapi/strapi/admin';

import type { FormDefinition } from '@cms/forms';

import { API, type DefinitionReport } from '../api';
import { useDebounced } from '../components/inputs';
import type { Selection } from '../lib/history';
import { parseDefinition, pointerTarget, toText } from '../lib/json';
import { useT } from '../utils/i18n';
import { useBuilder, useBuilderStore, useEditor } from './store';

interface Props {
  definition: FormDefinition;
  disabled: boolean;
  onReplace: (definition: FormDefinition) => void;
  onGoTo: (selection: Selection) => void;
}

export function JsonTab({ definition, disabled, onReplace, onGoTo }: Props) {
  const { t } = useT();
  const { post } = useFetchClient();
  const [text, setText] = React.useState(() => toText(definition));
  const [parseError, setParseError] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<DefinitionReport | null>(null);
  const lastSent = React.useRef(definition);

  // The visual builder (or undo) changed the definition: show it, unless it is what this tab just sent.
  React.useEffect(() => {
    if (definition === lastSent.current) return;
    lastSent.current = definition;
    setText(toText(definition));
    setParseError(null);
  }, [definition]);

  const debounced = useDebounced(definition, 400);
  React.useEffect(() => {
    // The server's check of the paused definition; a newer one aborts the older request.
    const controller = new AbortController();
    post<{ data: DefinitionReport }>(`${API}/forms/validate`, { definition: debounced }, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const value = data?.data;
        // Never trust the shape: a report needs two lists.
        setReport(value && Array.isArray(value.errors) && Array.isArray(value.warnings) ? value : null);
      })
      .catch(() => !controller.signal.aborted && setReport(null));
    return () => controller.abort();
  }, [debounced, post]);

  const onChange = (value: string) => {
    setText(value);
    const parsed = parseDefinition(value);
    if (!parsed.ok) {
      setParseError(parsed.error);
      return;
    }
    setParseError(null);
    lastSent.current = parsed.definition;
    onReplace(parsed.definition);
  };

  const issues = report ? [...report.errors.map((issue) => ({ ...issue, level: 'error' as const })), ...report.warnings.map((issue) => ({ ...issue, level: 'warning' as const }))] : [];

  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="json-tab">
      <Typography variant="pi" textColor="neutral600">
        {t('json.hint', 'JSON Schema 2020-12 (answers and validation) + JSON Forms UI schema (layout, rules) + x-cms extensions: packages/forms/SPEC.md. Changes here show in the builder and the preview at once.')}
      </Typography>
      {parseError && (
        <Alert variant="danger" title={t('json.notJson', 'Not applied: the text is not a valid definition')}>
          {parseError}
        </Alert>
      )}
      <Box background="neutral0" hasRadius shadow="tableShadow" padding={4}>
        <JSONInput aria-label={t('json.editor', 'Form definition (JSON)')} value={text} onChange={onChange} disabled={disabled} minHeight="60vh" maxHeight="70vh" />
      </Box>
      <Box>
        <Typography variant="sigma" textColor="neutral600">
          {report ? (report.ok ? t('json.valid', 'Valid definition') : t('json.invalid', '{n} error(s): publishing is blocked', { n: report.errors.length })) : t('json.checking', 'Checking…')}
          {report && report.warnings.length ? ` · ${t('json.warnings', '{n} warning(s)', { n: report.warnings.length })}` : ''}
        </Typography>
        <Flex tag="ul" direction="column" alignItems="stretch" gap={1} paddingTop={2} style={{ listStyle: 'none', padding: 0 }} data-testid="json-issues">
          {issues.map((issue) => {
            const target = pointerTarget(definition, issue.pointer);
            return (
              <Flex tag="li" key={`${issue.level}${issue.pointer}${issue.message}`} gap={2} padding={2} background={issue.level === 'error' ? 'danger100' : 'warning100'} hasRadius>
                <Typography fontWeight="bold" textColor={issue.level === 'error' ? 'danger700' : 'warning700'}>{issue.level === 'error' ? t('json.error', 'Error') : t('json.warning', 'Warning')}</Typography>
                <Typography tag="code" variant="pi" textColor="neutral800">{issue.pointer || '/'}</Typography>
                <Box flex="1"><Typography>{issue.message}</Typography></Box>
                {target && (
                  <Button size="S" variant="tertiary" onClick={() => onGoTo(target)}>
                    {t('json.goTo', 'Show in the builder')}
                  </Button>
                )}
              </Flex>
            );
          })}
        </Flex>
      </Box>
    </Flex>
  );
}

/** The tab as the builder mounts it (lazy): the definition from the builder's store. */
export default function JsonTabContainer({ onGoTo }: { onGoTo: (selection: Selection) => void }) {
  const store = useBuilderStore();
  const definition = useBuilder((state) => state.definition);
  const { disabled } = useEditor();
  const onReplace = React.useCallback((next: FormDefinition) => store.dispatch({ type: 'replace', definition: next, coalesce: 'json' }), [store]);
  return <JsonTab definition={definition} disabled={disabled} onReplace={onReplace} onGoTo={onGoTo} />;
}
