import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

const iconVariants = cva('shrink-0', {
  variants: {
    size: {
      sm: 'h-4 w-4',
      md: 'h-6 w-6',
      lg: 'h-8 w-8',
      xl: 'h-12 w-12',
    },
    variant: {
      default: 'text-foreground',
      muted: 'text-muted-foreground',
      primary: 'text-primary',
      accent: 'text-accent-foreground',
    },
  },
  defaultVariants: {
    size: 'md',
    variant: 'default',
  },
})

export interface IconProps extends VariantProps<typeof iconVariants> {
  icon: LucideIcon
  className?: string
  'aria-label'?: string
  'aria-hidden'?: boolean
}

export const Icon = React.forwardRef<SVGSVGElement, IconProps>(
  ({ icon: IconComponent, size, variant, className, ...props }, ref) => {
    return (
      <IconComponent
        ref={ref as any}
        className={cn(iconVariants({ size, variant, className }))}
        {...props}
      />
    )
  }
)

Icon.displayName = 'Icon'
