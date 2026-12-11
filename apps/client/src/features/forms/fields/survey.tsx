/**
 * Survey fields: a matrix (Likert: one choice per row, the columns shared)
 * and a ranking (drag, or move up and down with buttons; the new position
 * is announced).
 */
import { choiceOptions } from '@cms/forms'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { useState } from 'react'
import { useController } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { controlId, useFormRuntime } from '../context'
import { FieldShell } from '../field-shell'
import { textOf, type FieldProps } from './types'

export function MatrixField(props: FieldProps) {
  const { path, schema, label, description, help, required, disabled } = props
  const { idPrefix } = useFormRuntime()
  const { field } = useController({ name: path })
  const rows = Object.entries(schema.properties ?? {}).map(([value, row]) => ({ value, label: textOf(row.title) ?? value, columns: choiceOptions(row) }))
  const columns = rows[0]?.columns ?? []
  const answers = (field.value && typeof field.value === 'object' ? field.value : {}) as Record<string, string>
  const base = controlId(idPrefix, path)
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(control) => (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[32rem] border-collapse text-sm">
            <thead>
              <tr className="bg-muted/50">
                <td className="p-3" />
                {columns.map((column, index) => (
                  <th key={column.value} id={`${base}-col-${index}`} scope="col" className="p-3 text-center font-medium">
                    {String(column.label)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={row.value} className="border-t border-border">
                  <th id={`${base}-row-${rowIndex}`} scope="row" className="p-3 text-start font-normal">
                    {row.label}
                  </th>
                  {columns.map((column, columnIndex) => (
                    <td key={column.value} className="p-3 text-center">
                      <input
                        id={rowIndex === 0 && columnIndex === 0 ? control.id : undefined}
                        ref={rowIndex === 0 && columnIndex === 0 ? field.ref : undefined}
                        type="radio"
                        name={`${base}-${row.value}`}
                        aria-labelledby={`${base}-row-${rowIndex} ${base}-col-${columnIndex}`}
                        aria-invalid={control.invalid || undefined}
                        checked={answers[row.value] === column.value}
                        disabled={disabled}
                        onChange={() => field.onChange({ ...answers, [row.value]: column.value })}
                        onBlur={field.onBlur}
                        className="size-5 cursor-pointer accent-primary disabled:cursor-not-allowed"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </FieldShell>
  )
}

/** `list` with the item at `from` moved to `to`. */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item as T)
  return next
}

export function RankingField(props: FieldProps) {
  const { path, label, description, help, required, disabled } = props
  const t = useT()
  const { field } = useController({ name: path })
  const options = choiceOptions(props.schema).map((option) => ({ value: option.value, label: String(option.label) }))
  const labels = new Map(options.map((option) => [option.value, option.label]))
  const current = Array.isArray(field.value) ? (field.value as string[]).filter((value) => labels.has(value)) : []
  // The answer once the visitor orders the list; until then the options' own order shows.
  const order = current.length === options.length ? current : options.map((option) => option.value)
  const [announcement, setAnnouncement] = useState('')
  const [dragging, setDragging] = useState<number | null>(null)

  const reorder = (from: number, to: number, focus?: 'up' | 'down') => {
    if (to < 0 || to >= order.length || from === to) return
    const next = move(order, from, to)
    field.onChange(next)
    const item = labels.get(next[to]!) ?? ''
    setAnnouncement(t('formBuilder.moved', { item, position: to + 1, total: next.length }))
    if (focus) {
      // The button pressed, unless the item reached an end (that button is then disabled): the other one.
      const side = to === 0 ? 'down' : to === next.length - 1 ? 'up' : focus
      const id = side === 'up' && to === 0 ? undefined : `${field.name}-rank-${next[to]}-${side}`
      requestAnimationFrame(() => (id ? document.getElementById(id)?.focus() : undefined))
    }
  }

  return (
    <FieldShell path={path} label={label} description={description} help={help ?? t('formBuilder.ranking')} required={required} disabled={disabled} group>
      {(control) => (
        <>
          <ol className="flex flex-col gap-2" aria-describedby={control.describedBy}>
            {order.map((value, index) => {
              const item = labels.get(value) ?? value
              return (
                <li
                  key={value}
                  draggable={!disabled}
                  onDragStart={(event) => {
                    setDragging(index)
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', String(index))
                  }}
                  onDragOver={(event) => {
                    if (dragging === null) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    if (dragging !== null) reorder(dragging, index)
                    setDragging(null)
                  }}
                  onDragEnd={() => setDragging(null)}
                  data-rank-item={value}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border border-input bg-card px-3 py-2 text-sm',
                    dragging === index && 'opacity-50',
                    !disabled && 'cursor-grab active:cursor-grabbing',
                  )}
                >
                  <GripVertical aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                    {index + 1}
                  </span>
                  <span className="flex-1">{item}</span>
                  <Button
                    id={index === 0 ? control.id : `${field.name}-rank-${value}-up`}
                    ref={index === 0 ? field.ref : undefined}
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9"
                    disabled={disabled || index === 0}
                    aria-label={t('formBuilder.moveUp', { item })}
                    onClick={() => reorder(index, index - 1, 'up')}
                  >
                    <ArrowUp aria-hidden className="size-4" />
                  </Button>
                  <Button
                    id={`${field.name}-rank-${value}-down`}
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9"
                    disabled={disabled || index === order.length - 1}
                    aria-label={t('formBuilder.moveDown', { item })}
                    onClick={() => reorder(index, index + 1, 'down')}
                  >
                    <ArrowDown aria-hidden className="size-4" />
                  </Button>
                </li>
              )
            })}
          </ol>
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
        </>
      )}
    </FieldShell>
  )
}
