import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const containerVariants = cva('mx-auto px-4 sm:px-6 lg:px-8', {
  variants: {
    width: {
      sm: 'max-w-3xl',
      md: 'max-w-5xl',
      lg: 'max-w-7xl',
      xl: 'max-w-[1400px]',
      full: 'max-w-full',
    },
  },
  defaultVariants: {
    width: 'lg',
  },
})

export interface ContentContainerProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof containerVariants> {}

export const ContentContainer = React.forwardRef<HTMLDivElement, ContentContainerProps>(
  ({ className, width, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(containerVariants({ width, className }))}
        {...props}
      />
    )
  }
)

ContentContainer.displayName = 'ContentContainer'
