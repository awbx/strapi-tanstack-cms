/*
 * Provider marks for the sign-in buttons, as the providers' brand guidelines
 * ask: the logos unaltered, at their own colours, on the button styles below.
 *
 * - Microsoft (learn.microsoft.com/entra/identity-platform/howto-add-branding-in-apps):
 *   the four-square logo; light button #FFFFFF, 1px border #8C8C8C, text
 *   #5E5E5E; dark button #2F2F2F, text #FFFFFF. Segoe UI Semibold 15px where
 *   the system has it.
 * - Google (developers.google.com/identity/branding-guidelines): the
 *   standard colour "G" on white; light button #FFFFFF, 1px border #747775,
 *   text #1F1F1F; dark #131314, border #8E918F, text #E3E3E3. Roboto Medium
 *   14px where the system has it.
 */
import type { OAuthProvider } from '@cms/shared'
import { KeyRound } from 'lucide-react'

export function MicrosoftLogo({ className }: { className?: string }) {
  return (
    <svg aria-hidden focusable="false" viewBox="0 0 21 21" className={className}>
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  )
}

export function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg aria-hidden focusable="false" viewBox="0 0 48 48" className={className}>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/** The button look each provider asks for; others use the site's outline button. */
export const PROVIDER_BUTTON_CLASSES: Partial<Record<OAuthProvider, string>> = {
  microsoft:
    'border-[#8C8C8C] bg-white text-[#5E5E5E] font-semibold [font-family:"Segoe_UI",var(--font-sans)] hover:bg-[#F3F3F3] hover:text-[#5E5E5E] dark:border-[#2F2F2F] dark:bg-[#2F2F2F] dark:text-white dark:hover:bg-[#3B3B3B] dark:hover:text-white',
  google:
    'border-[#747775] bg-white text-[#1F1F1F] font-medium [font-family:Roboto,var(--font-sans)] hover:bg-[#F2F2F2] hover:text-[#1F1F1F] dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-[#202124] dark:hover:text-[#E3E3E3]',
}

export function ProviderLogo({ provider, className = 'size-5' }: { provider: string; className?: string }) {
  if (provider === 'microsoft') return <MicrosoftLogo className={className} />
  if (provider === 'google') return <GoogleLogo className={className} />
  if (provider === 'oidc') return <KeyRound aria-hidden className={className} />
  return null
}
