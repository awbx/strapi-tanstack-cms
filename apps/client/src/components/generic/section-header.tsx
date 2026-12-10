import * as React from 'react'
import { cn } from '@/lib/utils'
import { Text } from './text'

export interface SectionHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  label?: string
  title?: string | null
  description?: string | null
  align?: 'left' | 'center' | 'right'
}

/** A section's heading block: an optional small label, the h2, a lead sentence. */
export const SectionHeader = React.forwardRef<HTMLDivElement, SectionHeaderProps>(
  ({ label, title, description, align = 'left', className, children, ...props }, ref) => {
    const alignClasses = {
      left: 'text-left items-start',
      center: 'text-center items-center mx-auto',
      right: 'text-right items-end ml-auto',
    }

    if (!label && !title && !description && !children) return null

    return (
      <div
        ref={ref}
        className={cn('flex max-w-3xl flex-col gap-4', alignClasses[align], className)}
        {...props}
      >
        {label && <p className="text-sm font-medium text-primary">{label}</p>}
        {title && <Text variant="h2">{title}</Text>}
        {description && (
          <Text variant="lead" className="max-w-2xl">
            {description}
          </Text>
        )}
        {children}
      </div>
    )
  }
)

SectionHeader.displayName = 'SectionHeader'
