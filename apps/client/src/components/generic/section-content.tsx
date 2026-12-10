import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const contentVariants = cva('w-full', {
  variants: {
    layout: {
      default: 'flex flex-col gap-8',
      grid: 'grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 lg:gap-8',
      gridTwo: 'grid grid-cols-1 gap-8 md:grid-cols-2',
      gridFour: 'grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4',
      split: 'grid grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-16',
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
