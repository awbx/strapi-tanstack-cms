/**
 * The editing language, like the Content Manager's locale picker: a small
 * select of the form's languages, each with how many texts are not
 * translated yet; "Languages…" adds, removes or changes the default one.
 */
import * as React from 'react';

import { Badge, Box, Button, Field, Flex, IconButton, Modal, SingleSelect, SingleSelectOption, TextInput, Typography } from '@strapi/design-system';
import { Earth } from '@strapi/icons';

import { isLocaleCode, setLocales, type FormDefinition } from '@cms/forms';

import { useT } from '../utils/i18n';
import { useApply, useBuilder, useCheck, useEditor } from './store';

export const languageName = (code: string, adminLocale: string) => {
  try {
    const name = new Intl.DisplayNames([adminLocale], { type: 'language' }).of(code);
    return name && name !== code ? `${name.charAt(0).toUpperCase()}${name.slice(1)}` : code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
};

export function LocalePicker({ onChange }: { onChange: (locale: string) => void }) {
  const { t, locale: adminLocale } = useT();
  const { locale, disabled } = useEditor();
  const locales = useBuilder((state) => state.definition.locales);
  const defaultLocale = useBuilder((state) => state.definition.defaultLocale);
  const { marks } = useCheck();
  const [open, setOpen] = React.useState(false);
  return (
    <Flex gap={2}>
      <Box minWidth="22rem">
        <SingleSelect size="S" aria-label={t('builder.language', 'Editing language')} value={locale} onChange={(value: string | number) => onChange(String(value))} data-testid="locale-picker">
          {locales.map((code) => {
            const missing = marks.missingByLocale[code] ?? 0;
            const name = `${languageName(code, adminLocale)}${code === defaultLocale ? ` (${t('locales.default', 'default')})` : ''}`;
            return (
              <SingleSelectOption key={code} value={code} data-testid={`locale-${code}`}>
                {missing ? `${name} · ${t('builder.missing', '{n} text(s) not translated', { n: missing })}` : name}
              </SingleSelectOption>
            );
          })}
        </SingleSelect>
      </Box>
      {!disabled && (
        <IconButton label={t('builder.languages', 'Languages…')} variant="tertiary" onClick={() => setOpen(true)}>
          <Earth />
        </IconButton>
      )}
      {open && <LocalesDialog onClose={() => setOpen(false)} />}
    </Flex>
  );
}

function LocalesDialog({ onClose }: { onClose: () => void }) {
  const { t, locale: adminLocale } = useT();
  const apply = useApply();
  const definition = useBuilder((state) => state.definition) as FormDefinition;
  const { marks } = useCheck();
  const [locales, setList] = React.useState(definition.locales);
  const [defaultLocale, setDefault] = React.useState(definition.defaultLocale);
  const [code, setCode] = React.useState('');
  return (
    <Modal.Root open onOpenChange={(open: boolean) => !open && onClose()}>
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{t('locales.title', 'Languages of the form')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Flex direction="column" alignItems="stretch" gap={3}>
            {locales.map((item) => (
              <Flex key={item} gap={2} padding={3} background="neutral100" hasRadius>
                <Box flex="1">
                  <Typography fontWeight="semiBold">{languageName(item, adminLocale)}</Typography>{' '}
                  <Typography variant="pi" textColor="neutral600">{item}</Typography>
                </Box>
                {marks.missingByLocale[item] ? <Badge variant="warning">{t('builder.missing', '{n} text(s) not translated', { n: marks.missingByLocale[item] })}</Badge> : null}
                {item === defaultLocale ? (
                  <Badge>{t('locales.default', 'default')}</Badge>
                ) : (
                  <>
                    <Button size="S" variant="tertiary" onClick={() => setDefault(item)}>{t('locales.makeDefault', 'Make default')}</Button>
                    <Button size="S" variant="danger-light" onClick={() => setList(locales.filter((other) => other !== item))}>{t('locales.remove', 'Remove')}</Button>
                  </>
                )}
              </Flex>
            ))}
            <Flex gap={2} alignItems="flex-end">
              <Box flex="1">
                <Field.Root name="new-locale" hint={t('locales.hint', 'A language code: de, es, pt-BR… Texts in a removed language are kept, unused.')}>
                  <Field.Label>{t('locales.add', 'Add a language')}</Field.Label>
                  <TextInput value={code} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setCode(event.target.value.trim())} />
                  <Field.Hint />
                </Field.Root>
              </Box>
              <Button variant="secondary" disabled={!isLocaleCode(code) || locales.includes(code)} onClick={() => { setList([...locales, code]); setCode(''); }}>{t('locales.addButton', 'Add')}</Button>
            </Flex>
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close><Button variant="tertiary">{t('common.cancel', 'Cancel')}</Button></Modal.Close>
          <Button onClick={() => { apply((d) => setLocales(d, locales, defaultLocale)); onClose(); }}>{t('common.apply', 'Apply')}</Button>
        </Modal.Footer>
      </Modal.Content>
    </Modal.Root>
  );
}
