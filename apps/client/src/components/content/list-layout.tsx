import type * as React from 'react'

/** The top of a content list: the title in display size and one line about it. */
export function ListHeader({ title, description }: { title: string; description: string }) {
  return (
    <header className="max-w-3xl">
      <h1 className="text-5xl leading-[1.05] font-semibold sm:text-6xl lg:text-7xl">{title}</h1>
      <p className="mt-5 max-w-xl text-pretty text-lg text-muted-foreground sm:text-xl">{description}</p>
    </header>
  )
}

/*
 * No results (a category with nothing in it, a page past the end): say so and
 * offer the way back to the full list.
 */
export function ListEmpty({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children?: React.ReactNode
}) {
  return (
    <div className="relative isolate overflow-hidden rounded-2xl border border-dashed px-6 py-16 text-center sm:py-24">
      <div
        aria-hidden
        className="absolute left-1/2 top-1/2 -z-10 size-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/10 blur-3xl"
      />
      <p aria-hidden className="font-display text-7xl leading-none font-semibold tracking-tighter text-primary sm:text-8xl">
        0
      </p>
      <h2 className="mt-6 text-2xl font-semibold sm:text-3xl">{title}</h2>
      <p className="mx-auto mt-3 max-w-md text-pretty text-muted-foreground">{description}</p>
      {children && <div className="mt-8 flex flex-wrap justify-center gap-3">{children}</div>}
    </div>
  )
}
