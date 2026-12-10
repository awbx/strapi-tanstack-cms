import { type ReactNode, useEffect, useId, useRef } from 'react'

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

interface StepLayoutProps {
  title: string
  description?: string
  children: ReactNode
  footer: ReactNode
  /** Focus the heading when the step mounts (a step change, not the page load). */
  focusOnMount?: boolean
}

export function StepLayout({ title, description, children, footer, focusOnMount = false }: StepLayoutProps) {
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusOnMount) heading.current?.focus({ preventScroll: false })
    // Mount only: a re-render of the same step must not pull focus back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <Card role="group" aria-labelledby={headingId} className="rounded-2xl shadow-xs">
      <CardHeader className="px-5 pt-6 sm:px-8 sm:pt-7">
        <CardTitle className="font-display">
          <h2 id={headingId} ref={heading} tabIndex={-1} className="scroll-mt-24 text-2xl font-semibold focus-visible:outline-none">
            {title}
          </h2>
        </CardTitle>
        {description && <CardDescription className="text-pretty">{description}</CardDescription>}
      </CardHeader>
      <CardContent className="px-5 sm:px-8">
        <div className="grid gap-5 md:grid-cols-2">{children}</div>
      </CardContent>
      <CardFooter className="border-t px-5 pt-6 sm:px-8">{footer}</CardFooter>
    </Card>
  )
}
