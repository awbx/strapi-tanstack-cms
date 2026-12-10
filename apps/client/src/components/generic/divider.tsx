import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'

const dividerVariants = cva('relative', {
  variants: {
    dividerVariant: {
      // The separator is a 1px box, so its colour is a background.
      default: 'bg-border',
      muted: 'bg-muted-foreground/20',
      accent: 'bg-primary/40',
    },
    spacing: {
      sm: 'my-4',
      md: 'my-8',
      lg: 'my-12',
      xl: 'my-16',
    },
    withDot: {
      true: 'before:absolute before:left-1/2 before:top-1/2 before:-translate-x-1/2 before:-translate-y-1/2 before:size-1.5 before:rounded-full before:bg-primary',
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
