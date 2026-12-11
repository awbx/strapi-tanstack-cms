/**
 * Paths under src/ the hard-coded string check skips: shadcn/ui primitives
 * (their few words are overridden by the callers: `sr-only` "Close" is
 * passed in), devtools-only code.
 */
export const I18N_SCAN_EXCLUDE: readonly string[] = ['components/ui/']
