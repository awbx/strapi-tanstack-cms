import type { Back, GetState, Jump, Next, SetState, State } from '@formity/react'
import type { ReactNode, RefObject } from 'react'
import type { FieldValues } from 'react-hook-form'

/*
 * The building blocks of a Formity stepper (same layout as start-template's
 * demo project stepper): a flow whose `form.render` returns `StepRender`,
 * steps rendered with `StepForm`, page chrome (sidebar, summary) outside the
 * flow reading the values each step reports through `StepParams`.
 */

/**
 * What every `form.render` of the flow returns: the step's id next to its
 * node, so the page around the flow knows where it is.
 */
export interface StepRender<TId extends string = string> {
  id: TId
  node: ReactNode
}

/**
 * `jump` only exists inside a step's render scope, so each step publishes it
 * here on mount; the sidebar (outside the flow) navigates through this ref.
 */
export interface StepperHandle<TId extends string = string> {
  jump: (id: TId) => void
  /** Restores an exact flow position (browser back/forward, loop iterations). */
  restore: (state: State) => void
}

/**
 * The flow's `params`. A type alias, not an interface: Formity's
 * `Schema["params"]` must satisfy `Record<string, unknown>`.
 */
export type StepParams<TValues extends object = Record<string, unknown>, TId extends string = string> = {
  /** Each step reports its live fields; the page merges them into its snapshot. */
  onValuesChange: (values: Partial<TValues>) => void
  /** A full flow snapshot to persist (draft) and to track in browser history. */
  onPersist: (state: State) => void
  /**
   * Steps back through browser history so the Back button and the browser's
   * are inverses. False on the first entry: the caller falls back to Formity's `back`.
   */
  goBack: () => boolean
  handle: RefObject<StepperHandle<TId> | null>
  /**
   * When it holds `true`, a step moves focus to its heading as it mounts, so
   * keyboard and screen reader users land on the new step. The page sets it
   * once the first step is on screen (not on page load).
   */
  focusHeading?: RefObject<boolean>
}

/** What a step component receives from `form.render`. */
export interface StepComponentProps<
  TFields extends FieldValues,
  TValues extends object = Record<string, unknown>,
  TId extends string = string,
> {
  fields: TFields
  values: TValues
  params: StepParams<TValues, TId>
  next: Next<TFields>
  back: Back<TFields>
  jump: Jump<TFields>
  getState: GetState<TFields>
  setState: SetState
}
