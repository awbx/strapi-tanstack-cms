import type { z } from 'zod'

/*
 * The steps a page shows around a flow (sidebar, progress, review summary),
 * declared once next to the flow. The flow decides what is asked; this list
 * decides what is listed and how far the user may jump.
 */
export interface StepDefinition<TValues extends object, TId extends string = string> {
  id: TId
  label: string
  /** The step's own zod schema: a step is complete when the flow values pass it. */
  schema: z.ZodType
  /** For steps inside a condition/switch branch: listed only when this holds. */
  when?: (values: TValues) => boolean
  /** One-line recap for a review step. */
  summary?: (values: TValues) => string
}

export type EntryState = 'done' | 'active' | 'todo' | 'locked'

export interface SidebarEntry<TId extends string = string> {
  id: TId
  label: string
  state: EntryState
}

export function visibleSteps<TValues extends object, TId extends string>(steps: readonly StepDefinition<TValues, TId>[], values: TValues) {
  return steps.filter((step) => step.when?.(values) ?? true)
}

/**
 * Index of the furthest step the user may jump to: every step before it
 * validates. The last step is gated by its predecessors only.
 */
export function reachableStep<TValues extends object, TId extends string>(steps: readonly StepDefinition<TValues, TId>[], values: TValues) {
  const visible = visibleSteps(steps, values)
  for (let index = 0; index < visible.length - 1; index++) {
    if (!visible[index]!.schema.safeParse(values).success) return index
  }
  return visible.length - 1
}

/**
 * The sidebar entries. `current` is the id the flow renders; a position that
 * is not a listed step (a loop iteration) names its step through `parentOf`.
 */
export function sidebarEntries<TValues extends object, TId extends string>(
  steps: readonly StepDefinition<TValues, TId>[],
  values: TValues,
  current: string,
  parentOf: (id: string) => TId | undefined = () => undefined,
): SidebarEntry<TId>[] {
  const visible = visibleSteps(steps, values)
  const activeId = visible.some((step) => step.id === current) ? current : parentOf(current)
  const active = visible.findIndex((step) => step.id === activeId)
  const reachable = reachableStep(steps, values)

  return visible.map((step, index) => ({
    id: step.id,
    label: step.label,
    state: index === active ? 'active' : index > reachable ? 'locked' : step.schema.safeParse(values).success ? 'done' : 'todo',
  }))
}
