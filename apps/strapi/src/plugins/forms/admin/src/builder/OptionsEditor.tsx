/**
 * Choice options: a value (the answer, the same in every language) and a
 * label in the editing locale (the default locale's as placeholder), an
 * image for image choices; add, remove, reorder.
 */
import * as React from 'react';

import { Box, Button, Flex, IconButton, TextInput, Typography } from '@strapi/design-system';
import { ArrowDown, ArrowUp, Plus, Trash } from '@strapi/icons';

import { nameFromLabel, setTranslation, translate, type ChoiceOption } from '@cms/forms';

import { useT } from '../utils/i18n';

const PAGE = 30;

interface Props {
  options: ChoiceOption[];
  onChange: (options: ChoiceOption[]) => void;
  locale: string;
  defaultLocale: string;
  withImages?: boolean;
  disabled?: boolean;
  title?: string;
}

export function OptionsEditor({ options, onChange, locale, defaultLocale, withImages, disabled, title }: Props) {
  const { t } = useT();
  const [problem, setProblem] = React.useState<string | null>(null);
  // Long lists (countries, products…) render a page at a time.
  const [shown, setShown] = React.useState(PAGE);
  const update = (next: ChoiceOption[]) => {
    const values = next.map((option) => option.value);
    if (values.some((value) => !value) || new Set(values).size !== values.length) {
      setProblem(t('options.unique', 'Values must be unique and not empty.'));
      return;
    }
    setProblem(null);
    onChange(next);
  };
  const set = (index: number, patch: Partial<ChoiceOption>) => update(options.map((option, at) => (at === index ? { ...option, ...patch } : option)));
  const move = (index: number, delta: number) => {
    const next = [...options];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    update(next);
  };
  const add = () => {
    const taken = new Set(options.map((option) => option.value));
    let n = options.length + 1;
    while (taken.has(`option${n}`)) n += 1;
    update([...options, { value: `option${n}`, label: { [defaultLocale]: `${t('options.option', 'Option')} ${n}` } }]);
    setShown((current) => Math.max(current, options.length + 1));
  };

  return (
    <Flex direction="column" alignItems="stretch" gap={1} role="group" aria-label={title ?? t('options.title', 'Options')}>
      <Typography variant="sigma" textColor="neutral600">{title ?? t('options.title', 'Options')}</Typography>
      <Flex gap={1}>
        <Box flex="1"><Typography variant="pi" textColor="neutral600">{t('options.label', 'Label ({locale})', { locale: locale.toUpperCase() })}</Typography></Box>
        <Box width="120px"><Typography variant="pi" textColor="neutral600">{t('options.value', 'Value (stored)')}</Typography></Box>
        <Box width="96px" />
      </Flex>
      {options.slice(0, shown).map((option, index) => {
        const own = typeof option.label === 'string' ? (locale === defaultLocale ? option.label : '') : (option.label?.[locale] ?? '');
        return (
          <Box key={index} paddingBottom={withImages ? 2 : 0}>
            <Flex gap={1}>
              <Box flex="1">
                <TextInput
                  aria-label={t('options.labelOf', 'Label of option {n}', { n: index + 1 })}
                  disabled={disabled}
                  value={own}
                  placeholder={translate(option.label, defaultLocale, defaultLocale)}
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) => set(index, { label: setTranslation(option.label, locale, event.target.value, defaultLocale) })}
                  onBlur={() => {
                    // A fresh option takes its value from its first label.
                    if (/^option\d+$/.test(option.value) && own && locale === defaultLocale) {
                      const value = nameFromLabel(own);
                      if (!options.some((other, at) => at !== index && other.value === value)) set(index, { value });
                    }
                  }}
                />
              </Box>
              <Box width="120px">
                <TextInput aria-label={t('options.valueOf', 'Value of option {n}', { n: index + 1 })} disabled={disabled} value={option.value} onChange={(event: React.ChangeEvent<HTMLInputElement>) => set(index, { value: event.target.value })} />
              </Box>
              <Flex width="96px" gap={0}>
                <IconButton label={t('options.up', 'Move up')} variant="ghost" size="S" disabled={disabled || index === 0} onClick={() => move(index, -1)}><ArrowUp /></IconButton>
                <IconButton label={t('options.down', 'Move down')} variant="ghost" size="S" disabled={disabled || index === options.length - 1} onClick={() => move(index, 1)}><ArrowDown /></IconButton>
                <IconButton label={t('options.remove', 'Remove')} variant="ghost" size="S" disabled={disabled || options.length <= 1} onClick={() => update(options.filter((_item, at) => at !== index))}><Trash /></IconButton>
              </Flex>
            </Flex>
            {withImages && (
              <Flex gap={1} paddingTop={1}>
                <Box flex="1">
                  <TextInput aria-label={t('options.image', 'Image URL of option {n}', { n: index + 1 })} placeholder={t('options.imagePlaceholder', 'Image URL (/uploads/…)')} disabled={disabled} value={option.image ?? ''} onChange={(event: React.ChangeEvent<HTMLInputElement>) => set(index, { image: event.target.value || undefined })} />
                </Box>
                <Box flex="1">
                  <TextInput
                    aria-label={t('options.alt', 'Alternative text of option {n}', { n: index + 1 })}
                    placeholder={t('options.altPlaceholder', 'Alternative text')}
                    disabled={disabled}
                    value={typeof option.alt === 'string' ? option.alt : (option.alt?.[locale] ?? '')}
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => set(index, { alt: setTranslation(option.alt, locale, event.target.value, defaultLocale) })}
                  />
                </Box>
              </Flex>
            )}
          </Box>
        );
      })}
      {options.length > shown && (
        <Box>
          <Button variant="tertiary" size="S" onClick={() => setShown(options.length)}>
            {t('options.showAll', 'Show all {n} options', { n: options.length })}
          </Button>
        </Box>
      )}
      {problem && <Typography variant="pi" textColor="danger600" role="alert">{problem}</Typography>}
      {!disabled && (
        <Box>
          <Button variant="tertiary" size="S" startIcon={<Plus />} onClick={add}>{t('options.add', 'Add an option')}</Button>
        </Box>
      )}
    </Flex>
  );
}
