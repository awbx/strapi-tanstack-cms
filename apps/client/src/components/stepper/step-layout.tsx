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
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <div className="grid gap-4 md:grid-cols-2">{children}</div>
      </CardContent>
      <CardFooter>{footer}</CardFooter>
    </Card>
  )
}
