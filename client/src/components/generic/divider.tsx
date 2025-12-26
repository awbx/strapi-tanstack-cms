import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

const dividerVariants = cva('relative', {
  variants: {
    dividerVariant: {
      default: 'border-border',
      muted: 'border-muted-foreground/20',
      accent: 'border-accent',
    },
    spacing: {
      sm: 'my-4',
      md: 'my-8',
      lg: 'my-12',
      xl: 'my-16',
    },
    withDot: {
      true: 'before:absolute before:left-1/2 before:top-1/2 before:-translate-x-1/2 before:-translate-y-1/2 before:h-2 before:w-2 before:rounded-full before:bg-muted-foreground',
      false: '',
    },
  },
  defaultVariants: {
    dividerVariant: 'default',
    spacing: 'md',
    withDot: false,
  },
})

export interface DividerProps
  extends Omit<React.ComponentPropsWithoutRef<typeof Separator>, 'decorative'>,
    VariantProps<typeof dividerVariants> {}

export const Divider = React.forwardRef<
  React.ElementRef<typeof Separator>,
  DividerProps
>(({ className, dividerVariant, spacing, withDot, ...props }, ref) => {
  return (
    <Separator
      ref={ref}
      className={cn(dividerVariants({ dividerVariant, spacing, withDot, className }))}
      {...props}
    />
  )
})

Divider.displayName = 'Divider'
