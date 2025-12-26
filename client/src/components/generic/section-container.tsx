import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { ContentContainer } from '@/components/layout/content-container'

const sectionVariants = cva('relative w-full', {
  variants: {
    layout: {
      default: 'py-16 md:py-24',
      split: 'py-16 md:py-24',
      grid: 'py-16 md:py-24',
      fullWidth: 'py-0',
      compact: 'py-8 md:py-12',
      hero: 'py-24 md:py-32 lg:py-40',
    },
    background: {
      none: '',
      muted: 'bg-muted',
      accent: 'bg-accent',
      card: 'bg-card',
      primary: 'bg-primary text-primary-foreground',
      gradient: 'bg-gradient-to-br from-primary/5 to-accent/5',
    },
    width: {
      contained: '',
      full: 'px-0',
      narrow: '',
    },
    spacing: {
      default: '',
      tight: 'space-y-8',
      relaxed: 'space-y-16',
    },
  },
  defaultVariants: {
    layout: 'default',
    background: 'none',
    width: 'contained',
    spacing: 'default',
  },
})

export interface SectionContainerProps
  extends React.HTMLAttributes<HTMLElement>,
    VariantProps<typeof sectionVariants> {
  as?: 'section' | 'div' | 'article'
  container?: boolean
  containerWidth?: 'sm' | 'md' | 'lg' | 'xl' | 'full'
}

export const SectionContainer = React.forwardRef<HTMLElement, SectionContainerProps>(
  (
    {
      className,
      layout,
      background,
      width,
      spacing,
      as: Comp = 'section',
      container = true,
      containerWidth = 'lg',
      children,
      ...props
    },
    ref
  ) => {
    const content = container ? (
      <ContentContainer width={width === 'narrow' ? 'md' : containerWidth}>
        {children}
      </ContentContainer>
    ) : (
      children
    )

    return (
      <Comp
        ref={ref as any}
        className={cn(sectionVariants({ layout, background, width, spacing, className }))}
        {...props}
      >
        {content}
      </Comp>
    )
  }
)

SectionContainer.displayName = 'SectionContainer'
