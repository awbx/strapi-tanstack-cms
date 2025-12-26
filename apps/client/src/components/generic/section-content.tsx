import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const contentVariants = cva('w-full', {
  variants: {
    layout: {
      default: 'flex flex-col gap-8',
      grid: 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6',
      gridTwo: 'grid grid-cols-1 md:grid-cols-2 gap-8',
      gridFour: 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6',
      split: 'grid grid-cols-1 lg:grid-cols-2 gap-12 items-center',
      stack: 'flex flex-col gap-6',
    },
    align: {
      start: 'items-start',
      center: 'items-center',
      end: 'items-end',
    },
  },
  defaultVariants: {
    layout: 'default',
    align: 'start',
  },
})

export interface SectionContentProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof contentVariants> {}

export const SectionContent = React.forwardRef<HTMLDivElement, SectionContentProps>(
  ({ className, layout, align, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(contentVariants({ layout, align, className }))}
        {...props}
      />
    )
  }
)

SectionContent.displayName = 'SectionContent'
