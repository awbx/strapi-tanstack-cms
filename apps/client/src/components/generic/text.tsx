import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/*
 * The type scale. h1-h3 are Fraunces (set in styles.css on the elements); the
 * variants give them size and weight, so a `<Text variant="h3" as="h2">` keeps
 * the look of an h3 with the right place in the outline.
 */
const textVariants = cva('', {
  variants: {
    variant: {
      h1: 'scroll-m-20 font-display text-5xl leading-[1.02] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl',
      h2: 'scroll-m-20 font-display text-3xl leading-tight font-medium tracking-tight text-balance sm:text-4xl lg:text-5xl',
      h3: 'scroll-m-20 font-display text-2xl leading-snug font-medium tracking-tight text-balance sm:text-3xl',
      h4: 'scroll-m-20 text-lg leading-snug font-semibold',
      p: 'leading-7 text-pretty',
      lead: 'text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl',
      large: 'text-lg font-semibold',
      small: 'text-sm font-medium leading-none',
      muted: 'text-sm leading-6 text-muted-foreground',
    },
    // No default: text inherits its alignment from the layout around it.
    align: {
      left: 'text-left',
      center: 'text-center',
      right: 'text-right',
    },
  },
  defaultVariants: {
    variant: 'p',
  },
})

export interface TextProps
  extends React.HTMLAttributes<HTMLElement>,
    VariantProps<typeof textVariants> {
  as?: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'p' | 'span' | 'div'
}

export const Text = React.forwardRef<HTMLElement, TextProps>(
  ({ className, variant, align, as, ...props }, ref) => {
    // Semantic element from the variant unless `as` says otherwise.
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
