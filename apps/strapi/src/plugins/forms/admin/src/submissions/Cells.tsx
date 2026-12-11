/**
 * The submissions table's cells: one per column, the answer drawn for its
 * type from the list's text (`cells[path]`): one line with an ellipsis, a
 * file count, "Signed", a pin's coordinates, a colour swatch. Rows are
 * memoized: selecting a row or typing in the search does not redraw them.
 */
import * as React from 'react';

import { Box, Checkbox, Flex, Typography } from '@strapi/design-system';
import { File, Image, Pencil, PinMap } from '@strapi/icons';
import { Table, useTable } from '@strapi/strapi/admin';
import { Link } from 'react-router-dom';

import { formatDate, type SubmissionItem } from '../api';
import type { Column } from '../lib/table';
import { useT } from '../utils/i18n';
import { StatusBadge } from './shared';

const DASH = '-';

const Text = ({ children, bold }: { children: string; bold?: boolean }) => (
  <Typography textColor="neutral800" ellipsis maxWidth="30rem" display="block" fontWeight={bold ? 'bold' : undefined} title={children}>
    {children}
  </Typography>
);

const WithIcon = ({ icon, children }: { icon: React.ReactNode; children: string }) => (
  <Flex gap={2} minWidth={0}>
    <Box color="neutral500" display="flex" aria-hidden flex="none">
      {icon}
    </Box>
    <Text>{children}</Text>
  </Flex>
);

/** One cell's content (no `<td>`). */
export function cellContent(row: SubmissionItem, column: Column, bold: boolean): React.ReactNode {
  switch (column.id) {
    case 'createdAt':
      return <Text bold={bold}>{formatDate(row.createdAt)}</Text>;
    case 'submissionStatus':
      return <StatusBadge status={row.submissionStatus} />;
    case 'email':
      return <Text>{row.email ?? DASH}</Text>;
    case 'language':
      return <Text>{row.language?.toUpperCase() ?? DASH}</Text>;
    case 'version':
      return <Text>{`v${row.version}`}</Text>;
    case 'assignee':
      return <Text>{row.assignee?.name ?? DASH}</Text>;
    default: {
      const value = row.cells?.[column.id.slice('field:'.length)];
      if (!value) return <Text>{DASH}</Text>;
      switch (column.type) {
        case 'file':
          return <WithIcon icon={<File />}>{value}</WithIcon>;
        case 'imageCapture':
          return <WithIcon icon={<Image />}>{value}</WithIcon>;
        case 'signature':
          return <WithIcon icon={<Pencil />}>{value}</WithIcon>;
        case 'mapPin':
          return <WithIcon icon={<PinMap />}>{value}</WithIcon>;
        case 'color':
          return (
            <Flex gap={2}>
              <Box aria-hidden width="1.2rem" height="1.2rem" hasRadius borderColor="neutral200" flex="none" style={{ background: /^#[0-9a-f]{3,8}$/i.test(value) ? value : 'transparent' }} />
              <Text>{value}</Text>
            </Flex>
          );
        default:
          return <Text>{value}</Text>;
      }
    }
  }
}

interface RowProps {
  row: SubmissionItem;
  columns: Column[];
  /** The detail page's URL of the row (with the table's query, for previous / next). */
  href: string;
  onOpen: (href: string) => void;
}

/** The row's checkbox: re-renders only when this row's selection changes. */
function SelectCell({ row }: { row: SubmissionItem }) {
  const { t } = useT();
  const selected = useTable('SelectCell', (state) => state.selectedRows.some((item) => item.id === row.id));
  const selectRow = useTable('SelectCell', (state) => state.selectRow);
  return (
    <Table.Cell onClick={(event: React.MouseEvent) => event.stopPropagation()}>
      <Checkbox aria-label={t('bulk.select', 'Select the submission of {date}', { date: formatDate(row.createdAt) })} checked={selected} onCheckedChange={() => selectRow(row)} />
    </Table.Cell>
  );
}

/** A row: the checkbox, the cells; a click (or Enter on the first cell's link) opens the submission. */
export const SubmissionRow = React.memo(function SubmissionRow({ row, columns, href, onOpen }: RowProps) {
  const { t } = useT();
  const bold = row.submissionStatus === 'new';
  return (
    <Table.Row onClick={() => onOpen(href)} style={{ cursor: 'pointer' }} data-testid={`submission-row-${row.id}`}>
      <SelectCell row={row} />
      {columns.map((column, index) => (
        <Table.Cell key={column.id}>
          {index === 0 ? (
            <Typography
              tag={Link}
              to={href}
              onClick={(event: React.MouseEvent) => event.stopPropagation()}
              textColor="neutral800"
              fontWeight={bold ? 'bold' : undefined}
              ellipsis
              maxWidth="30rem"
              display="block"
              style={{ textDecoration: 'none' }}
            >
              {column.id === 'submissionStatus' ? t(`submission.${row.submissionStatus}`, row.submissionStatus) : cellText(row, column)}
            </Typography>
          ) : (
            cellContent(row, column, bold)
          )}
        </Table.Cell>
      ))}
    </Table.Row>
  );
});

/** A cell as plain text (the first column, a link). */
function cellText(row: SubmissionItem, column: Column): string {
  switch (column.id) {
    case 'createdAt':
      return formatDate(row.createdAt);
    case 'email':
      return row.email ?? DASH;
    case 'language':
      return row.language?.toUpperCase() ?? DASH;
    case 'version':
      return `v${row.version}`;
    case 'assignee':
      return row.assignee?.name ?? DASH;
    default:
      return row.cells?.[column.id.slice('field:'.length)] || DASH;
  }
}
