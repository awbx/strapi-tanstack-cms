/**
 * The palette and the canvas, in one drag-and-drop context (@dnd-kit):
 * palette items are dragged in (or clicked: added after the selection),
 * canvas rows are reordered and moved between containers. Keyboard: Tab to
 * a row's handle, Space to lift, arrows to move, Space to drop, Escape to
 * cancel (announced to screen readers); the selected row also has "move
 * up / down" buttons.
 */
import * as React from 'react';

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge, Box, Flex, IconButton, Typography } from '@strapi/design-system';
import { ArrowDown, ArrowUp, Drag, Duplicate, Eye, Trash } from '@strapi/icons';

import { translate, type FormDefinition, type LabelElement } from '@cms/forms';

import type { Selection } from '../lib/history';
import { PALETTE, typeName, type PaletteType } from '../lib/palette';
import { dropTarget, flatten, samePath, selectedPath, unplacedFields, type Row, type Target } from '../lib/tree';
import { useT } from '../utils/i18n';

const PALETTE_PREFIX = 'palette:';

function PaletteItem({ type, onAdd, disabled }: { type: PaletteType; onAdd: (type: PaletteType) => void; disabled: boolean }) {
  const { locale } = useT();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `${PALETTE_PREFIX}${type}`, disabled });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={() => onAdd(type)}
      disabled={disabled}
      data-testid={`palette-${type}`}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '6px 8px',
        border: '1px solid #dcdce4',
        borderRadius: 4,
        background: isDragging ? '#f0f0ff' : '#fff',
        cursor: disabled ? 'not-allowed' : 'grab',
        fontSize: 13,
        color: '#32324d',
      }}
    >
      {typeName(type, locale)}
    </button>
  );
}

export function Palette({ onAdd, disabled }: { onAdd: (type: PaletteType) => void; disabled: boolean }) {
  const { t, locale } = useT();
  return (
    <Flex direction="column" alignItems="stretch" gap={3} aria-label={t('builder.palette', 'Field types')} role="region">
      <Typography variant="pi" textColor="neutral600">{t('builder.paletteHint', 'Click to add after the selected field, or drag into the form.')}</Typography>
      {PALETTE.map((group) => (
        <Box key={group.id}>
          <Typography variant="sigma" textColor="neutral600">{locale.startsWith('fr') ? group.label.fr : group.label.en}</Typography>
          <Flex direction="column" alignItems="stretch" gap={1} paddingTop={1}>
            {group.types.map((type) => (
              <PaletteItem key={type} type={type} onAdd={onAdd} disabled={disabled} />
            ))}
          </Flex>
        </Box>
      ))}
    </Flex>
  );
}

export interface RowInfo {
  label: string;
  badges: string[];
  errors: number;
}

interface RowProps {
  row: Row;
  info: RowInfo;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  onDuplicate?: () => void;
}

function CanvasRow({ row, info, selected, disabled, onSelect, onMove, onRemove, onDuplicate }: RowProps) {
  const { t, locale } = useT();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({ id: row.id, disabled: disabled || row.kind === 'end' });
  const style: React.CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    marginLeft: row.depth * 20,
  };
  if (row.kind === 'end') {
    return (
      <div ref={setNodeRef} style={{ ...style, transform: undefined }} data-testid={`drop-${row.id}`}>
        <Box padding={2} hasRadius borderStyle="dashed" borderWidth="1px" borderColor={isOver ? 'primary600' : 'neutral200'} background={isOver ? 'primary100' : undefined}>
          <Typography variant="pi" textColor="neutral500">
            {row.childCount ? t('builder.dropEnd', 'Drop here to add at the end') : t('builder.dropEmpty', 'Empty: drop fields here')}
          </Typography>
        </Box>
      </div>
    );
  }
  const container = row.kind === 'step' || row.kind === 'section' || row.kind === 'repeater';
  return (
    <div ref={setNodeRef} style={style}>
      <Box
        padding={2}
        hasRadius
        background={selected ? 'primary100' : row.kind === 'step' ? 'neutral150' : 'neutral0'}
        borderColor={info.errors ? 'danger600' : selected ? 'primary600' : 'neutral200'}
        borderStyle="solid"
        borderWidth="1px"
        onClick={onSelect}
        style={{ cursor: 'pointer' }}
        data-testid={`row-${row.fieldPath ?? row.id}`}
      >
        <Flex gap={2}>
          <button
            ref={setActivatorNodeRef}
            type="button"
            {...attributes}
            {...listeners}
            disabled={disabled}
            aria-label={t('builder.dragHandle', 'Move {label}: press Space, then the arrow keys', { label: info.label })}
            style={{ background: 'none', border: 0, cursor: disabled ? 'default' : 'grab', padding: 2, display: 'flex' }}
          >
            <Drag aria-hidden />
          </button>
          <Box flex="1" style={{ minWidth: 0 }}>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onSelect();
              }}
              aria-pressed={selected}
              style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', width: '100%', cursor: 'pointer' }}
            >
              <Typography fontWeight={container ? 'bold' : 'semiBold'} ellipsis>{info.label || '—'}</Typography>
            </button>
            <Flex gap={1} wrap="wrap">
              <Typography variant="pi" textColor="neutral600">{typeName(row.type, locale)}{row.fieldPath ? ` · ${row.fieldPath}` : ''}</Typography>
              {info.badges.map((badge) => (
                <Badge key={badge} size="S">{badge}</Badge>
              ))}
              {info.errors > 0 && <Badge size="S" variant="danger">{t('builder.errors', '{n} error(s)', { n: info.errors })}</Badge>}
            </Flex>
          </Box>
          {selected && !disabled && (
            <Flex gap={1} onClick={(event: React.MouseEvent) => event.stopPropagation()}>
              <IconButton label={t('builder.moveUp', 'Move up')} variant="ghost" size="S" onClick={() => onMove(-1)}><ArrowUp /></IconButton>
              <IconButton label={t('builder.moveDown', 'Move down')} variant="ghost" size="S" onClick={() => onMove(1)}><ArrowDown /></IconButton>
              {onDuplicate && <IconButton label={t('builder.duplicate', 'Duplicate')} variant="ghost" size="S" onClick={onDuplicate}><Duplicate /></IconButton>}
              <IconButton label={t('builder.remove', 'Remove')} variant="ghost" size="S" onClick={onRemove}><Trash /></IconButton>
            </Flex>
          )}
        </Flex>
      </Box>
    </div>
  );
}

interface CanvasProps {
  definition: FormDefinition;
  locale: string;
  selection: Selection;
  disabled: boolean;
  rowInfo: (row: Row) => RowInfo;
  onSelect: (selection: Selection) => void;
  onAdd: (type: PaletteType, target?: Target) => void;
  onMoveRow: (row: Row, target: Target) => void;
  onMoveBy: (row: Row, delta: -1 | 1) => void;
  onRemove: (selection: Selection) => void;
  onDuplicate: (fieldPath: string) => void;
  /** The palette, rendered inside the same drag context. */
  palette: React.ReactNode;
  children?: React.ReactNode;
}

export function BuilderDnd({ definition, locale, selection, disabled, rowInfo, onSelect, onAdd, onMoveRow, onMoveBy, onRemove, onDuplicate, palette, children }: CanvasProps) {
  const { t, locale: adminLocale } = useT();
  const rows = React.useMemo(() => flatten(definition), [definition]);
  const [active, setActive] = React.useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const selected = selectedPath(definition, selection);
  const hidden = unplacedFields(definition);

  const describe = (id: string | number | undefined) => {
    if (id === undefined) return '';
    const text = String(id);
    if (text.startsWith(PALETTE_PREFIX)) return typeName(text.slice(PALETTE_PREFIX.length) as PaletteType, adminLocale);
    const row = rows.find((candidate) => candidate.id === text);
    return row ? (row.kind === 'end' ? t('builder.endOf', 'the end of the container') : rowInfo(row).label || typeName(row.type, adminLocale)) : '';
  };
  const announcements: Announcements = {
    onDragStart: ({ active: item }) => t('builder.a11yStart', 'Picked up {item}.', { item: describe(item.id) }),
    onDragOver: ({ active: item, over }) => (over ? t('builder.a11yOver', '{item} is over {over}.', { item: describe(item.id), over: describe(over.id) }) : t('builder.a11yNowhere', '{item} is not over a place.', { item: describe(item.id) })),
    onDragEnd: ({ active: item, over }) => (over ? t('builder.a11yDrop', '{item} was dropped at {over}.', { item: describe(item.id), over: describe(over.id) }) : t('builder.a11yCancel', 'Moving {item} was cancelled.', { item: describe(item.id) })),
    onDragCancel: ({ active: item }) => t('builder.a11yCancel', 'Moving {item} was cancelled.', { item: describe(item.id) }),
  };

  const onDragStart = (event: DragStartEvent) => setActive(String(event.active.id));
  const onDragEnd = (event: DragEndEvent) => {
    setActive(null);
    if (!event.over) return;
    const id = String(event.active.id);
    const overId = String(event.over.id);
    if (id.startsWith(PALETTE_PREFIX)) {
      const type = id.slice(PALETTE_PREFIX.length) as PaletteType;
      const target = dropTarget(rows, type, overId);
      if (target) onAdd(type, target);
      return;
    }
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return;
    const target = dropTarget(rows, row, overId);
    if (target) onMoveRow(row, target);
  };

  const label = (row: Row) => rowInfo(row).label;
  const overlay = active ? (active.startsWith(PALETTE_PREFIX) ? typeName(active.slice(PALETTE_PREFIX.length) as PaletteType, adminLocale) : label(rows.find((row) => row.id === active)!)) : null;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)} accessibility={{ announcements }}>
      <Flex alignItems="flex-start" gap={4}>
        <Box width="220px" style={{ flexShrink: 0, position: 'sticky', top: 16, maxHeight: 'calc(100vh - 120px)', overflowY: 'auto' }}>
          {palette}
        </Box>
        <Box flex="1" style={{ minWidth: 0 }}>
          <SortableContext items={rows.map((row) => row.id)} strategy={verticalListSortingStrategy}>
            <Flex direction="column" alignItems="stretch" gap={1} role="list" aria-label={t('builder.canvas', 'Form fields')} data-testid="canvas">
              {rows.map((row) => (
                <div role="listitem" key={row.id}>
                  <CanvasRow
                    row={row}
                    info={row.kind === 'end' ? { label: '', badges: [], errors: 0 } : rowInfo(row)}
                    selected={Boolean(selected && row.kind !== 'end' && samePath(selected, row.path))}
                    disabled={disabled}
                    onSelect={() => onSelect(row.fieldPath ? { kind: 'field', path: row.fieldPath } : { kind: 'element', path: row.path })}
                    onMove={(delta) => onMoveBy(row, delta)}
                    onRemove={() => onRemove(row.fieldPath ? { kind: 'field', path: row.fieldPath } : { kind: 'element', path: row.path })}
                    onDuplicate={row.kind === 'control' && row.fieldPath ? () => onDuplicate(row.fieldPath!) : undefined}
                  />
                </div>
              ))}
            </Flex>
          </SortableContext>
          {hidden.length > 0 && (
            <Box paddingTop={4}>
              <Typography variant="sigma" textColor="neutral600">{t('builder.hiddenFields', 'Hidden fields (not shown, filled from the URL or the profile)')}</Typography>
              <Flex direction="column" alignItems="stretch" gap={1} paddingTop={1}>
                {hidden.map((field) => (
                  <Box
                    key={field.path}
                    padding={2}
                    hasRadius
                    borderStyle="solid"
                    borderWidth="1px"
                    borderColor={selection?.kind === 'field' && selection.path === field.path ? 'primary600' : 'neutral200'}
                    background="neutral100"
                  >
                    <button type="button" onClick={() => onSelect({ kind: 'field', path: field.path })} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', width: '100%', textAlign: 'left' }} data-testid={`row-${field.path}`}>
                      <Flex gap={2}>
                        <Eye aria-hidden />
                        <Typography>{translate(field.schema.title, locale, definition.defaultLocale) || field.name}</Typography>
                        <Typography variant="pi" textColor="neutral600">{field.path}</Typography>
                      </Flex>
                    </button>
                  </Box>
                ))}
              </Flex>
            </Box>
          )}
          {children}
        </Box>
      </Flex>
      <DragOverlay>{overlay ? <Box padding={2} background="neutral0" shadow="popupShadow" hasRadius><Typography fontWeight="semiBold">{overlay}</Typography></Box> : null}</DragOverlay>
    </DndContext>
  );
}

/** What a row shows: its label in the editing locale (texts of structure elements), badges, error count. */
export function rowLabel(definition: FormDefinition, row: Row, locale: string): string {
  const element = row.element;
  if (!element) return '';
  const text = (value: unknown) => translate(value as never, locale, definition.defaultLocale);
  if (row.kind === 'control' || row.kind === 'repeater') {
    const schema = (() => {
      try {
        const parts = row.fieldPath!.split('.');
        let at = definition.schema;
        for (const part of parts) at = (at.type === 'array' ? at.items! : at).properties![part];
        return at;
      } catch {
        return undefined;
      }
    })();
    return text(schema?.title) || row.fieldPath || '';
  }
  if (row.kind === 'label') {
    const label = element as LabelElement;
    if (label['x-cms']?.widget === 'image') return text(label['x-cms']?.alt) || String(label['x-cms']?.src ?? '') || 'Image';
    if (label['x-cms']?.widget === 'divider') return '———';
    if (label['x-cms']?.widget === 'captcha') return 'CAPTCHA';
    return text(label.text);
  }
  return text((element as { label?: unknown }).label);
}
