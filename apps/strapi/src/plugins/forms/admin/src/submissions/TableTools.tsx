/**
 * The submissions table's view settings, as the Content Manager's (the cog
 * at the end of the actions row): the displayed columns, shown / hidden and
 * moved up / down, kept per user and form on this browser, and a reset.
 */
import * as React from 'react';

import { Checkbox, Flex, IconButton, Popover, TextButton, Typography } from '@strapi/design-system';
import { ArrowDown, ArrowUp, Cog } from '@strapi/icons';

import { moveColumn, toggleColumn, type Column, type ColumnPrefs } from '../lib/table';
import { useT, type Translate } from '../utils/i18n';

export const columnLabel = (t: Translate, column: Column) =>
  column.kind === 'fixed' ? t(`column.${column.id}`, column.label) : `${column.label}${column.removed ? ` ${t('column.removed', '(removed)')}` : ''}`;

type Arranged = Array<Column & { visible: boolean }>;

export function ViewSettings({ columns, onChange }: { columns: Arranged; onChange: (prefs: ColumnPrefs) => void }) {
  const { t } = useT();
  return (
    <Popover.Root>
      <Popover.Trigger>
        <IconButton label={t('columns.settings', 'View settings')} data-testid="columns-button">
          <Cog />
        </IconButton>
      </Popover.Trigger>
      <Popover.Content side="bottom" align="end" sideOffset={4}>
        <Flex alignItems="stretch" direction="column" padding={3} gap={3}>
          <Flex tag="fieldset" direction="column" alignItems="stretch" gap={1} borderWidth={0} maxHeight="32rem" padding={1} overflow="auto">
            <Flex justifyContent="space-between" gap={2}>
              <Typography tag="legend" variant="pi" fontWeight="bold">
                {t('columns.title', 'Columns')}
              </Typography>
              <TextButton onClick={() => onChange({ order: [], hidden: [], shown: [] })}>{t('columns.reset', 'Default columns')}</TextButton>
            </Flex>
            <Typography variant="pi" textColor="neutral600">
              {t('columns.hint', 'Your choice is kept for this form on this browser.')}
            </Typography>
            <Flex tag="ul" direction="column" alignItems="stretch" paddingTop={2} margin={0} style={{ listStyle: 'none' }}>
              {columns.map((column, index) => {
                const label = columnLabel(t, column);
                return (
                  <Flex tag="li" key={column.id} gap={2} justifyContent="space-between" background={column.visible ? 'primary100' : 'transparent'} hasRadius paddingLeft={2} paddingRight={1} paddingTop={1} paddingBottom={1} marginBottom={1}>
                    <Checkbox checked={column.visible} onCheckedChange={() => onChange(toggleColumn(columns, column.id))} name={column.id}>
                      <Typography fontSize={1} textColor={column.removed ? 'neutral600' : 'neutral800'}>
                        {label}
                      </Typography>
                    </Checkbox>
                    <Flex gap={0}>
                      <IconButton label={t('columns.up', 'Move {name} up', { name: label })} variant="ghost" size="S" disabled={index === 0} onClick={() => onChange(moveColumn(columns, column.id, -1))}>
                        <ArrowUp />
                      </IconButton>
                      <IconButton label={t('columns.down', 'Move {name} down', { name: label })} variant="ghost" size="S" disabled={index === columns.length - 1} onClick={() => onChange(moveColumn(columns, column.id, 1))}>
                        <ArrowDown />
                      </IconButton>
                    </Flex>
                  </Flex>
                );
              })}
            </Flex>
          </Flex>
        </Flex>
      </Popover.Content>
    </Popover.Root>
  );
}
