/**
 * The palette and the canvas, in one drag-and-drop context (@dnd-kit).
 *
 * The palette is a card of field types, grouped and searchable: click one
 * (or Enter) to add it after the selection, or drag it into the form. The
 * canvas lists the form like the Content-Type Builder lists attributes:
 * drag handle, type icon, label (red * when required), badges, and
 * edit / more / delete buttons. Keyboard: Tab to a row's handle, Space to
 * lift, arrows to move, Space to drop, Escape to cancel (announced to
 * screen readers); Alt+↑ / Alt+↓ move the focused row one place.
 *
 * Rendering: rows are memoized with primitive props and the sortable ids
 * are kept stable while the structure does not change, so typing a label
 * re-renders that one row, not the list.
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
import { Badge, Box, Flex, IconButton, Menu, Searchbar, Typography } from '@strapi/design-system';
import { ArrowDown, ArrowUp, Drag, Duplicate, More, Pencil, Plus, Trash } from '@strapi/icons';
import { EmptyDocuments } from '@strapi/icons/symbols';
import { styled } from 'styled-components';

import { translate, type FormDefinition, type LabelElement } from '@cms/forms';

import type { Selection } from '../lib/history';
import { markKey } from '../lib/marks';
import { filterPalette, typeName, type PaletteType } from '../lib/palette';
import { addFromPalette, defaultTarget, dropTarget, duplicateField, flatten, moveBy, moveRow, samePath, selectedPath, unplacedFields, type Row, type RowKind } from '../lib/tree';
import { useT } from '../utils/i18n';
import { TypeIcon } from './icons';
import { useApply, useBuilder, useBuilderStore, useCheck, useEditor } from './store';

const PALETTE_PREFIX = 'palette:';

/* -------------------------------------------------------------------------------------------------
 * Drag-and-drop context (palette + canvas)
 * -----------------------------------------------------------------------------------------------*/

/** What a row shows: its label in the editing locale (texts of structure elements). */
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

/** Whether a field is required (in its object's `required` list). */
function isRequired(definition: FormDefinition, fieldPath: string): boolean {
  const parts = fieldPath.split('.');
  const name = parts.pop()!;
  let container = definition.schema;
  for (const part of parts) container = container.properties?.[part]?.items ?? container;
  return (container.required ?? []).includes(name);
}

const selectionOf = (row: Pick<Row, 'fieldPath' | 'path'>): Selection => (row.fieldPath ? { kind: 'field', path: row.fieldPath } : { kind: 'element', path: row.path });

export function BuilderDnd({ children }: { children: React.ReactNode }) {
  const store = useBuilderStore();
  const apply = useApply();
  const { locale } = useEditor();
  const { t, locale: adminLocale } = useT();
  const [active, setActive] = React.useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const describe = (id: string | number | undefined) => {
    if (id === undefined) return '';
    const text = String(id);
    if (text.startsWith(PALETTE_PREFIX)) return typeName(text.slice(PALETTE_PREFIX.length) as PaletteType, adminLocale);
    const definition = store.getState().definition;
    const row = flatten(definition).find((candidate) => candidate.id === text);
    return row ? (row.kind === 'end' ? t('builder.endOf', 'the end of the container') : rowLabel(definition, row, locale) || typeName(row.type, adminLocale)) : '';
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
    const rows = flatten(store.getState().definition);
    if (id.startsWith(PALETTE_PREFIX)) {
      const type = id.slice(PALETTE_PREFIX.length) as PaletteType;
      const target = dropTarget(rows, type, overId);
      if (target) apply((d) => addFromPalette(d, type, target));
      return;
    }
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return;
    const target = dropTarget(rows, row, overId);
    if (target) apply((d) => moveRow(d, row, target));
  };

  const overlay = (() => {
    if (!active) return null;
    if (active.startsWith(PALETTE_PREFIX)) {
      const type = active.slice(PALETTE_PREFIX.length) as PaletteType;
      return { type, label: typeName(type, adminLocale) };
    }
    const definition = store.getState().definition;
    const row = flatten(definition).find((candidate) => candidate.id === active);
    return row ? { type: row.type, label: rowLabel(definition, row, locale) || typeName(row.type, adminLocale) } : null;
  })();

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)} accessibility={{ announcements }}>
      {children}
      <DragOverlay>
        {overlay ? (
          <Flex gap={3} padding={3} background="neutral0" shadow="filterShadow" hasRadius>
            <TypeIcon type={overlay.type} />
            <Typography fontWeight="bold" textColor="neutral800">{overlay.label}</Typography>
          </Flex>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/* -------------------------------------------------------------------------------------------------
 * Palette
 * -----------------------------------------------------------------------------------------------*/

const PaletteButton = styled.button<{ $dragging: boolean }>`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spaces[2]};
  width: 100%;
  padding: ${({ theme }) => theme.spaces[2]};
  border: 1px solid ${({ theme, $dragging }) => ($dragging ? theme.colors.primary600 : theme.colors.neutral200)};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme, $dragging }) => ($dragging ? theme.colors.primary100 : theme.colors.neutral0)};
  color: ${({ theme }) => theme.colors.neutral800};
  cursor: grab;
  text-align: left;
  touch-action: none;

  &:hover:not(:disabled) {
    background: ${({ theme }) => theme.colors.primary100};
    border-color: ${({ theme }) => theme.colors.primary200};
  }
  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: 2px;
  }
  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

const PaletteItem = React.memo(function PaletteItem({ type, name, onAdd, disabled }: { type: PaletteType; name: string; onAdd: (type: PaletteType) => void; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `${PALETTE_PREFIX}${type}`, disabled });
  // Pointer drags only: Enter and Space click (add), keyboard users move fields on the canvas.
  return (
    <PaletteButton
      ref={setNodeRef}
      type="button"
      aria-describedby={attributes['aria-describedby']}
      onPointerDown={listeners?.onPointerDown as React.PointerEventHandler<HTMLButtonElement> | undefined}
      onClick={() => onAdd(type)}
      disabled={disabled}
      $dragging={isDragging}
      data-testid={`palette-${type}`}
    >
      <TypeIcon type={type} size="2.4rem" />
      <Typography variant="omega" textColor="neutral800" ellipsis>
        {name}
      </Typography>
    </PaletteButton>
  );
});

/** The field types, grouped and searchable, in a card (the left column). */
export const Palette = React.memo(function Palette() {
  const { t, locale } = useT();
  const { disabled } = useEditor();
  const store = useBuilderStore();
  const apply = useApply();
  const [query, setQuery] = React.useState('');
  const groups = React.useMemo(() => filterPalette(query), [query]);
  const onAdd = React.useCallback((type: PaletteType) => apply((d) => addFromPalette(d, type, defaultTarget(d, store.getState().selection))), [apply, store]);
  return (
    <Flex direction="column" alignItems="stretch" gap={4} tag="section" aria-labelledby="forms-palette-title" data-testid="palette">
      <Typography id="forms-palette-title" tag="h2" variant="sigma" textColor="neutral600" textTransform="uppercase">
        {t('builder.palette', 'Field types')}
      </Typography>
      <Searchbar
        name="palette-search"
        size="S"
        value={query}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
        onClear={() => setQuery('')}
        clearLabel={t('builder.paletteClear', 'Clear the search')}
        placeholder={t('builder.paletteSearch', 'Search a field type')}
      >
        {t('builder.paletteSearch', 'Search a field type')}
      </Searchbar>
      <Typography variant="pi" textColor="neutral600">{t('builder.paletteHint', 'Click to add after the selected field, or drag into the form.')}</Typography>
      {groups.length === 0 && <Typography variant="omega" textColor="neutral600">{t('builder.paletteNone', 'No field type matches.')}</Typography>}
      {groups.map((group) => (
        <Flex key={group.id} direction="column" alignItems="stretch" gap={2} role="group" aria-label={locale.startsWith('fr') ? group.label.fr : group.label.en}>
          <Typography variant="pi" fontWeight="bold" textColor="neutral600">
            {locale.startsWith('fr') ? group.label.fr : group.label.en}
          </Typography>
          {group.types.map((type) => (
            <PaletteItem key={type} type={type} name={typeName(type, locale)} onAdd={onAdd} disabled={disabled} />
          ))}
        </Flex>
      ))}
    </Flex>
  );
});

/* -------------------------------------------------------------------------------------------------
 * Canvas
 * -----------------------------------------------------------------------------------------------*/

const RowItem = styled.li<{ $selected: boolean; $container: boolean; $depth: number }>`
  list-style: none;
  border-top: 1px solid ${({ theme }) => theme.colors.neutral150};
  background: ${({ theme, $selected, $container }) => ($selected ? theme.colors.primary100 : $container ? theme.colors.neutral100 : theme.colors.neutral0)};
  box-shadow: ${({ theme, $selected }) => ($selected ? `inset 3px 0 0 ${theme.colors.primary600}` : 'none')};
  padding-left: calc(${({ theme }) => theme.spaces[2]} + ${({ $depth }) => $depth} * ${({ theme }) => theme.spaces[6]});
  cursor: pointer;

  &:first-child {
    border-top: 0;
  }
  &:hover {
    background: ${({ theme, $selected }) => ($selected ? theme.colors.primary100 : theme.colors.neutral100)};
  }
`;

const RowButton = styled.button`
  display: flex;
  align-items: baseline;
  gap: ${({ theme }) => theme.spaces[1]};
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
  text-align: left;
  color: inherit;
  min-width: 0;

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: 2px;
  }
`;

const DropZone = styled.li<{ $depth: number }>`
  list-style: none;
  padding: ${({ theme }) => theme.spaces[2]} ${({ theme }) => theme.spaces[4]};
  padding-left: calc(${({ theme }) => theme.spaces[4]} + ${({ $depth }) => $depth} * ${({ theme }) => theme.spaces[6]});
  border-top: 1px solid ${({ theme }) => theme.colors.neutral150};
`;

const DropBox = styled(Flex)<{ $over: boolean }>`
  border: 1px dashed ${({ theme, $over }) => ($over ? theme.colors.primary600 : theme.colors.neutral300)};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme, $over }) => ($over ? theme.colors.primary100 : 'transparent')};
  cursor: pointer;
`;

export interface RowActions {
  select: (id: string) => void;
  edit: (id: string) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  move: (id: string, delta: -1 | 1) => void;
}

interface RowProps {
  id: string;
  kind: RowKind;
  depth: number;
  type: PaletteType;
  fieldPath?: string;
  label: string;
  required: boolean;
  /** Badge texts joined by "\n" (a primitive keeps the memo cheap). */
  badges: string;
  untranslated: number;
  errors: number;
  selected: boolean;
  disabled: boolean;
  /** End rows: the container is empty. */
  empty?: boolean;
  /** End rows: the form's own end. */
  root?: boolean;
  actions: RowActions;
}

const CanvasRow = React.memo(function CanvasRow({ id, kind, depth, type, fieldPath, label, required, badges, untranslated, errors, selected, disabled, empty, root, actions }: RowProps) {
  const { t, locale } = useT();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver } = useSortable({ id, disabled: disabled || kind === 'end' });
  if (kind === 'end') {
    return (
      <DropZone ref={setNodeRef} $depth={depth} data-testid={`drop-${id}`}>
        <DropBox $over={isOver} gap={3} padding={root && empty ? 6 : 3} direction={root && empty ? 'column' : 'row'} justifyContent="center" onClick={() => actions.select(id)}>
          {root && empty ? <Box width="16rem" height="8.8rem" aria-hidden><EmptyDocuments width="100%" height="100%" /></Box> : <Plus aria-hidden fill="neutral500" />}
          <Typography variant={root && empty ? 'delta' : 'pi'} textColor="neutral600" textAlign="center">
            {root && empty ? t('builder.empty', 'Add fields from the left: click one, or drag it here.') : empty ? t('builder.dropEmpty', 'Empty: drop fields here') : t('builder.dropEnd', 'Drop here to add at the end')}
          </Typography>
        </DropBox>
      </DropZone>
    );
  }
  const container = kind === 'step' || kind === 'section' || kind === 'repeater';
  const list = badges ? badges.split('\n') : [];
  const shown = label || '—';
  return (
    <RowItem
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      $selected={selected}
      $container={container}
      $depth={depth}
      onClick={() => actions.select(id)}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (!event.altKey || disabled || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
        event.preventDefault();
        actions.move(id, event.key === 'ArrowUp' ? -1 : 1);
      }}
      data-testid={`row-${fieldPath ?? id}`}
    >
      <Flex gap={2} paddingTop={3} paddingBottom={3} paddingRight={4}>
        <IconButton
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          variant="ghost"
          withTooltip={false}
          disabled={disabled}
          label={t('builder.dragHandle', 'Move {label}: press Space, then the arrow keys', { label: shown })}
          style={{ cursor: disabled ? 'default' : 'grab' }}
          onClick={(event: React.MouseEvent) => event.stopPropagation()}
        >
          <Drag />
        </IconButton>
        <TypeIcon type={type} />
        <Box flex="1" minWidth={0}>
          <RowButton
            type="button"
            aria-pressed={selected}
            onClick={(event) => {
              event.stopPropagation();
              actions.select(id);
            }}
          >
            <Typography fontWeight="bold" textColor="neutral800" ellipsis>
              {shown}
            </Typography>
            {required && (
              <Typography textColor="danger600" aria-label={t('badge.required', 'required')}>
                *
              </Typography>
            )}
          </RowButton>
          <Flex gap={2} wrap="wrap" paddingTop={1}>
            <Typography variant="pi" textColor="neutral600">
              {typeName(type, locale)}
              {fieldPath ? ` · ${fieldPath}` : ''}
            </Typography>
            {list.map((badge) => (
              <Badge key={badge} size="S">
                {badge}
              </Badge>
            ))}
            {untranslated > 0 && (
              <Badge size="S" variant="warning">
                {t('builder.untranslatedShort', '{n} to translate', { n: untranslated })}
              </Badge>
            )}
            {errors > 0 && (
              <Badge size="S" variant="danger">
                {t('builder.errors', '{n} error(s)', { n: errors })}
              </Badge>
            )}
          </Flex>
        </Box>
        {!disabled && (
          <Flex gap={1} onClick={(event: React.MouseEvent) => event.stopPropagation()}>
            <IconButton variant="ghost" label={t('builder.edit', 'Edit {label}', { label: shown })} onClick={() => actions.edit(id)}>
              <Pencil />
            </IconButton>
            <Menu.Root>
              <Menu.Trigger tag={IconButton} icon={<More />} variant="ghost" label={t('builder.more', 'More actions for {label}', { label: shown })} />
              <Menu.Content popoverPlacement="bottom-end">
                <Menu.Item startIcon={<ArrowUp />} onSelect={() => actions.move(id, -1)}>{t('builder.moveUp', 'Move up')}</Menu.Item>
                <Menu.Item startIcon={<ArrowDown />} onSelect={() => actions.move(id, 1)}>{t('builder.moveDown', 'Move down')}</Menu.Item>
                {kind === 'control' && fieldPath && (
                  <Menu.Item startIcon={<Duplicate />} onSelect={() => actions.duplicate(id)}>{t('builder.duplicate', 'Duplicate')}</Menu.Item>
                )}
              </Menu.Content>
            </Menu.Root>
            <IconButton variant="ghost" label={t('builder.removeLabel', 'Delete {label}', { label: shown })} onClick={() => actions.remove(id)}>
              <Trash />
            </IconButton>
          </Flex>
        )}
      </Flex>
    </RowItem>
  );
});

const List = styled.ul`
  margin: 0;
  padding: 0;
`;

interface CanvasProps {
  /** Removing asks first when it matters (a step, a field other logic tests). */
  onRemove: (selection: Selection) => void;
  /** "Edit": select and move the focus to the property panel. */
  onEdit: (selection: Selection) => void;
}

export const Canvas = React.memo(function Canvas({ onRemove, onEdit }: CanvasProps) {
  const { t } = useT();
  const store = useBuilderStore();
  const apply = useApply();
  const definition = useBuilder((state) => state.definition);
  const selection = useBuilder((state) => state.selection);
  const { locale, disabled } = useEditor();
  const { marks } = useCheck();
  const rows = React.useMemo(() => flatten(definition), [definition]);
  const idsKey = rows.map((row) => row.id).join('|');
  // Same structure, same array: the sortable context (and every row) stays put while typing.
  const ids = React.useMemo(() => idsKey.split('|'), [idsKey]);
  const selected = selectedPath(definition, selection);
  const hidden = unplacedFields(definition);

  const handlers = React.useRef({ onRemove, onEdit });
  handlers.current = { onRemove, onEdit };
  const actions = React.useMemo<RowActions>(() => {
    const find = (id: string) => flatten(store.getState().definition).find((row) => row.id === id);
    const target = (id: string): Selection => {
      const rows = flatten(store.getState().definition);
      const row = rows.find((candidate) => candidate.id === id);
      if (!row) return null;
      if (row.kind !== 'end') return selectionOf(row);
      // An end row stands for its container (a palette click then adds inside it); the form's own end, for nothing.
      if (!row.path.length) return null;
      const containerPath = row.path[row.path.length - 1] === 'detail' ? row.path.slice(0, -1) : row.path;
      const container = rows.find((other) => other.kind !== 'end' && samePath(other.path, containerPath));
      return container ? selectionOf(container) : null;
    };
    return {
      select: (id) => store.dispatch({ type: 'select', selection: target(id) }),
      edit: (id) => handlers.current.onEdit(target(id)),
      remove: (id) => handlers.current.onRemove(target(id)),
      duplicate: (id) => {
        const row = find(id);
        if (row?.fieldPath) apply((d) => duplicateField(d, row.fieldPath!));
      },
      move: (id, delta) => {
        const row = find(id);
        if (row) apply((d) => moveBy(d, row.path, delta) ?? d);
      },
    };
  }, [store, apply]);

  return (
    <Box background="neutral0" hasRadius shadow="tableShadow" data-testid="canvas-card">
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <List aria-label={t('builder.canvas', 'Form fields')} data-testid="canvas">
          {rows.map((row) => {
            if (row.kind === 'end') {
              return (
                <CanvasRow
                  key={row.id}
                  id={row.id}
                  kind="end"
                  depth={row.depth}
                  type={row.type}
                  label=""
                  required={false}
                  badges=""
                  untranslated={0}
                  errors={0}
                  selected={false}
                  disabled={disabled}
                  empty={!row.childCount}
                  root={row.path.length === 0}
                  actions={actions}
                />
              );
            }
            const key = markKey(selectionOf(row));
            const element = row.element;
            const badges: string[] = [];
            if (element?.rule) badges.push(element.rule.effect === 'SHOW' || element.rule.effect === 'HIDE' ? t('badge.conditional', 'conditional') : t('badge.locked', 'read-only rule'));
            if (element?.['x-cms']?.requiredWhen) badges.push(t('badge.requiredWhen', 'required when…'));
            if (element?.['x-cms']?.next?.length) badges.push(t('badge.skip', 'skip logic'));
            return (
              <CanvasRow
                key={row.id}
                id={row.id}
                kind={row.kind}
                depth={row.depth}
                type={row.type}
                fieldPath={row.fieldPath}
                label={rowLabel(definition, row, locale)}
                required={Boolean(row.fieldPath && isRequired(definition, row.fieldPath))}
                badges={badges.join('\n')}
                untranslated={marks.untranslated.get(key) ?? 0}
                errors={marks.errors.get(key) ?? 0}
                selected={Boolean(selected && samePath(selected, row.path))}
                disabled={disabled}
                actions={actions}
              />
            );
          })}
        </List>
      </SortableContext>
      {hidden.length > 0 && (
        <Box borderColor="neutral150" borderStyle="solid" borderWidth="1px 0 0 0" padding={4}>
          <Typography tag="h3" variant="sigma" textColor="neutral600" textTransform="uppercase">
            {t('builder.hiddenFields', 'Hidden fields (not shown, filled from the URL or the profile)')}
          </Typography>
          <List>
            {hidden.map((field) => {
              const isSelected = selection?.kind === 'field' && selection.path === field.path;
              return (
                <RowItem key={field.path} $selected={isSelected} $container={false} $depth={0} onClick={() => store.dispatch({ type: 'select', selection: { kind: 'field', path: field.path } })} data-testid={`row-${field.path}`}>
                  <Flex gap={3} paddingTop={3} paddingBottom={3} paddingRight={4}>
                    <TypeIcon type="hidden" />
                    <RowButton type="button" aria-pressed={isSelected}>
                      <Typography fontWeight="bold" textColor="neutral800" ellipsis>
                        {translate(field.schema.title, locale, definition.defaultLocale) || field.name}
                      </Typography>
                    </RowButton>
                    <Typography variant="pi" textColor="neutral600">
                      {field.path}
                    </Typography>
                  </Flex>
                </RowItem>
              );
            })}
          </List>
        </Box>
      )}
    </Box>
  );
});
