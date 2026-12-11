/**
 * The pattern (regular expression) of a text field: a preset or a custom
 * pattern, checked as the server checks it (syntax with the `u` flag, the
 * ReDoS lint, the length limit) with the reason shown inline and the place
 * of a syntax error, a note when the pattern is not anchored, and a box to
 * test a value as you type. A pattern is applied only once it is valid, so
 * a half-written one never blocks saving.
 */
import * as React from 'react';

import { Box, Button, Field, Flex, SingleSelect, SingleSelectOption, Status, TextInput, Typography } from '@strapi/design-system';
import { styled } from 'styled-components';

import { checkPattern, PATTERN_PRESETS, presetOf, testPattern } from '../lib/pattern';
import { useT, type Translate } from '../utils/i18n';

const presetName = (t: Translate, id: string) =>
  ({
    email: t('pattern.preset.email', 'Email address'),
    phoneE164: t('pattern.preset.phoneE164', 'Phone number (E.164, +33…)'),
    url: t('pattern.preset.url', 'Web address (http, https)'),
    postalCodeFr: t('pattern.preset.postalCodeFr', 'French postal code'),
    alphanumeric: t('pattern.preset.alphanumeric', 'Letters and digits'),
    letters: t('pattern.preset.letters', 'Letters only (any language)'),
    digits: t('pattern.preset.digits', 'Digits only'),
    slug: t('pattern.preset.slug', 'Slug (lowercase-with-dashes)'),
    siret: t('pattern.preset.siret', 'SIRET number (14 digits)'),
  })[id] ?? id;

const Code = styled.pre`
  margin: 0;
  padding: ${({ theme }) => theme.spaces[2]};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral100};
  color: ${({ theme }) => theme.colors.neutral800};
  font-family: monospace;
  font-size: ${({ theme }) => theme.fontSizes[1]};
  white-space: pre;
  overflow-x: auto;
`;

const Mono = styled(TextInput)`
  font-family: monospace;
`;

interface Props {
  fieldPath: string;
  value: string;
  disabled: boolean;
  onChange: (pattern: string) => void;
}

export function PatternEditor({ fieldPath, value, disabled, onChange }: Props) {
  const { t } = useT();
  const [draft, setDraft] = React.useState(value);
  const [sample, setSample] = React.useState('');
  // Follow outside changes (undo, the JSON tab, a preset).
  React.useEffect(() => setDraft(value), [value]);
  const check = React.useMemo(() => checkPattern(draft), [draft]);
  const preset = presetOf(draft);
  const update = (next: string) => {
    setDraft(next);
    if (!next || checkPattern(next).ok) onChange(next);
  };
  const id = `pattern-${fieldPath}`;
  const error = !draft || check.ok
    ? undefined
    : check.kind === 'syntax'
      ? t('pattern.syntax', 'Not a valid pattern: {message} (at character {position}).', { message: check.message, position: check.position + 1 })
      : check.kind === 'unsafe'
        ? t('pattern.unsafe', 'Refused: {reason}. Such patterns can freeze the server on a crafted answer (ReDoS). Avoid repeating a group that itself repeats.', { reason: check.message })
        : t('pattern.length', 'Refused: longer than {limit} characters.', { limit: check.limit });
  const matches = draft && check.ok && sample ? testPattern(draft, sample) : null;
  const example = PATTERN_PRESETS.find((item) => item.id === preset)?.example;

  return (
    <Flex direction="column" alignItems="stretch" gap={3} data-testid="pattern-editor">
      <Field.Root name={`${id}-preset`}>
        <Field.Label>{t('pattern.preset', 'Preset')}</Field.Label>
        <SingleSelect
          disabled={disabled}
          value={preset || 'none'}
          onChange={(next: string | number) => {
            if (next === 'none') update('');
            else if (next !== 'custom') update(PATTERN_PRESETS.find((item) => item.id === next)?.pattern ?? '');
          }}
        >
          <SingleSelectOption value="none">{t('pattern.none', 'No pattern')}</SingleSelectOption>
          {PATTERN_PRESETS.map((item) => (
            <SingleSelectOption key={item.id} value={item.id}>
              {presetName(t, item.id)}
            </SingleSelectOption>
          ))}
          <SingleSelectOption value="custom">{t('pattern.custom', 'Custom pattern')}</SingleSelectOption>
        </SingleSelect>
      </Field.Root>
      <Field.Root name={id} error={error} hint={t('pattern.hint', 'A JavaScript regular expression (Unicode). Checked on the site and again by the server.')}>
        <Field.Label>{t('props.pattern', 'Pattern (regular expression)')}</Field.Label>
        <Mono disabled={disabled} value={draft} placeholder="^[A-Z]{2}[0-9]{4}$" spellCheck={false} autoComplete="off" onChange={(event: React.ChangeEvent<HTMLInputElement>) => update(event.target.value)} />
        <Field.Hint />
        <Field.Error />
      </Field.Root>
      {!check.ok && check.kind === 'syntax' && draft && (
        <Code aria-label={t('pattern.where', 'Where the pattern breaks')}>
          {draft}
          {'\n'}
          {' '.repeat(check.position)}^
        </Code>
      )}
      {check.ok && draft && !check.anchored && (
        <Box padding={3} background="warning100" hasRadius borderColor="warning200" borderStyle="solid" borderWidth="1px">
          <Flex direction="column" alignItems="flex-start" gap={2}>
            <Typography variant="pi" textColor="warning700">
              {t('pattern.anchor', 'Not anchored: it matches when any part of the answer fits ("abc12345" matches [0-9]{5}). Start with ^ and end with $ to check the whole answer.')}
            </Typography>
            {!disabled && (
              <Button size="S" variant="secondary" onClick={() => update(`${draft.startsWith('^') ? '' : '^'}${draft}${draft.endsWith('$') ? '' : '$'}`)}>
                {t('pattern.anchorIt', 'Match the whole answer (^…$)')}
              </Button>
            )}
          </Flex>
        </Box>
      )}
      {draft && check.ok && (
        <Field.Root name={`${id}-test`} hint={example ? t('pattern.example', 'e.g. {example}', { example }) : undefined}>
          <Field.Label>{t('pattern.test', 'Test a value')}</Field.Label>
          <TextInput value={sample} data-testid="pattern-test" onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSample(event.target.value)} />
          <Field.Hint />
        </Field.Root>
      )}
      {matches !== null && (
        <Box aria-live="polite">
          <Status variant={matches ? 'success' : 'danger'} size="S" data-testid="pattern-result">
            <Typography variant="omega" fontWeight="bold">
              {matches ? t('pattern.match', 'Matches: this answer is accepted') : t('pattern.noMatch', 'Does not match: this answer is refused')}
            </Typography>
          </Status>
        </Box>
      )}
    </Flex>
  );
}
