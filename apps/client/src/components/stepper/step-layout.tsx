import type { ReactNode } from 'react'

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'

interface StepLayoutProps {
  title: string
  description?: string
  children: ReactNode
  footer: ReactNode
}

export function StepLayout({ title, description, children, footer }: StepLayoutProps) {
  return (
    <Card className="rounded-2xl shadow-xs">
      <CardHeader className="px-5 pt-6 sm:px-8 sm:pt-7">
        <CardTitle className="font-display">{title}</CardTitle>
        {description && <CardDescription className="text-pretty">{description}</CardDescription>}
      </CardHeader>
      <CardContent className="px-5 sm:px-8">
        <div className="grid gap-5 md:grid-cols-2">{children}</div>
      </CardContent>
      <CardFooter className="border-t px-5 pt-6 sm:px-8">{footer}</CardFooter>
    </Card>
  )
}
