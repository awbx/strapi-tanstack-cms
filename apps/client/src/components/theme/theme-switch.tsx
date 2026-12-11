/**
 * The theme switch: Light, Dark or System (lib/theme). A menu in the navbar,
 * a segmented control (a radio group: arrow keys move and choose) in the
 * mobile menu. The trigger's icon follows the `dark` class through CSS, so it
 * is right from the first paint, before hydration.
 */
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group'
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import { useRef } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useT } from '@/lib/i18n/use-t'
import { parseThemeChoice, THEME_CHOICES, type ThemeChoice } from '@/lib/theme/theme'
import { useTheme } from '@/lib/theme/use-theme'
import { cn } from '@/lib/utils'

const ARROW_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])

const ICONS: Record<ThemeChoice, LucideIcon> = { light: Sun, dark: Moon, system: Monitor }

function useChoiceLabels() {
  const t = useT()
  return { light: t('theme.light'), dark: t('theme.dark'), system: t('theme.system') } satisfies Record<ThemeChoice, string>
}

export function ThemeSwitch({ className, align = 'end' }: { className?: string; align?: 'start' | 'end' }) {
  const { choice, setChoice } = useTheme()
  const labels = useChoiceLabels()
  const t = useT()

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn('rounded-full', className)}
          aria-label={t('theme.current', { name: labels[choice] })}
          data-testid="theme-switch"
        >
          <Sun aria-hidden className="size-[1.1rem] dark:hidden" />
          <Moon aria-hidden className="hidden size-[1.1rem] dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-40">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t('theme.label')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={choice} onValueChange={(value) => setChoice(parseThemeChoice(value))}>
          {THEME_CHOICES.map((option) => {
            const Icon = ICONS[option]
            return (
              <DropdownMenuRadioItem key={option} value={option} className="cursor-pointer gap-2">
                <Icon aria-hidden className="size-4 text-muted-foreground" />
                {labels[option]}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The mobile menu's control: three segments, the current one pressed in. */
export function ThemeSegmented({ className }: { className?: string }) {
  const { choice, setChoice } = useTheme()
  const labels = useChoiceLabels()
  const t = useT()
  // Arrow keys move and choose (WAI-ARIA radio group). Radix detects the
  // arrow with a document listener, which runs after React's own (the app
  // hydrates the whole document), so the focus it moves does not check: the
  // group notes the arrow itself, before the roving focus moves.
  const arrowed = useRef(false)

  return (
    <RadioGroupPrimitive.Root
      onKeyDownCapture={(event) => {
        arrowed.current = ARROW_KEYS.has(event.key)
      }}
      onPointerDownCapture={() => {
        arrowed.current = false
      }}
      value={choice}
      onValueChange={(value) => setChoice(parseThemeChoice(value))}
      aria-label={t('theme.label')}
      orientation="horizontal"
      className={cn('grid grid-cols-3 gap-1 rounded-full border border-foreground/15 bg-background p-1', className)}
      data-testid="theme-segmented"
    >
      {THEME_CHOICES.map((option) => {
        const Icon = ICONS[option]
        return (
          <RadioGroupPrimitive.Item
            key={option}
            value={option}
            onFocus={() => {
              // The focus moves on the next task (after a quick key-up too).
              if (arrowed.current) setChoice(option)
              arrowed.current = false
            }}
            className={cn(
              'flex h-9 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium text-muted-foreground transition-colors',
              'hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
              'data-[state=checked]:bg-foreground data-[state=checked]:text-background',
            )}
          >
            <Icon aria-hidden className="size-4" />
            {labels[option]}
          </RadioGroupPrimitive.Item>
        )
      })}
    </RadioGroupPrimitive.Root>
  )
}
