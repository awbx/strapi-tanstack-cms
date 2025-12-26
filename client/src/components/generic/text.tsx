import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const textVariants = cva('', {
  variants: {
    variant: {
      h1: 'scroll-m-20 text-4xl font-extrabold tracking-tight lg:text-5xl',
      h2: 'scroll-m-20 text-3xl font-semibold tracking-tight lg:text-4xl',
      h3: 'scroll-m-20 text-2xl font-semibold tracking-tight',
      h4: 'scroll-m-20 text-xl font-semibold tracking-tight',
      p: 'leading-7',
      lead: 'text-xl text-muted-foreground',
      large: 'text-lg font-semibold',
      small: 'text-sm font-medium leading-none',
      muted: 'text-sm text-muted-foreground',
    },
    align: {
      left: 'text-left',
      center: 'text-center',
      right: 'text-right',
    },
  },
  defaultVariants: {
    variant: 'p',
    align: 'left',
  },
})

export interface TextProps
  extends React.HTMLAttributes<HTMLElement>,
    VariantProps<typeof textVariants> {
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'p' | 'span' | 'div'
}

export const Text = React.forwardRef<HTMLElement, TextProps>(
  ({ className, variant, align, as, ...props }, ref) => {
    // Determine the element type
    // Default to semantic HTML based on variant if 'as' not specified
    const defaultElement = (() => {
      if (as) return as
      switch (variant) {
        case 'h1':
          return 'h1'
        case 'h2':
          return 'h2'
        case 'h3':
          return 'h3'
        case 'h4':
          return 'h4'
        case 'lead':
        case 'p':
        default:
          return 'p'
        case 'large':
        case 'small':
        case 'muted':
          return 'span'
      }
    })()

    const Comp = defaultElement as any

    return (
      <Comp
        ref={ref}
        className={cn(textVariants({ variant, align, className }))}
        {...props}
      />
    )
  }
)

Text.displayName = 'Text'
