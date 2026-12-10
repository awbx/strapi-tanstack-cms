import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { ContentContainer } from '@/components/layout/content-container'

/*
 * Every page section sits in one of these, so the vertical rhythm of a page is
 * set here: one step for ordinary sections, a larger one for the hero.
 */
const sectionVariants = cva('relative w-full', {
  variants: {
    layout: {
      default: 'py-20 md:py-28',
      split: 'py-20 md:py-28',
      grid: 'py-20 md:py-28',
      fullWidth: 'py-0',
      compact: 'py-12 md:py-16',
      hero: 'pt-16 pb-12 md:pt-24 md:pb-16 lg:pt-28 lg:pb-20',
    },
    background: {
      none: '',
      muted: 'bg-muted',
      accent: 'bg-accent',
      card: 'bg-card',
      primary: 'bg-primary text-primary-foreground',
      secondary: 'bg-secondary text-secondary-foreground',
      // Kept for existing callers: a faint warm wash, not a gradient.
      gradient: 'bg-linear-to-b from-accent/40 to-background',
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
