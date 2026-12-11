import {
  PROFILE_INTERESTS,
  PROFILE_LANGUAGES,
  TEAM_SIZES,
  type ProfileAbout,
  type ProfileForm,
  type ProfileInterest,
  type ProfileLanguage,
  type ProfilePreferences,
  type ProfileWork,
  type TeamSize,
} from '@cms/strapi-schemas/auth'
import type { SessionUser } from '@cms/strapi-client/auth'
import { Sparkles } from 'lucide-react'
import type { UseFormReturn } from 'react-hook-form'

import { ChoiceChipsField } from '@/components/forms/fields/choice-chips'
import { SelectField } from '@/components/forms/fields/select'
import { SwitchField } from '@/components/forms/fields/switch'
import { TextField } from '@/components/forms/fields/text'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'
import type { Translator } from '@/lib/i18n/translate'

/*
 * The profile's fields, one group per step of the "complete your profile"
 * flow. The flow and the account page's Profile section render the same
 * groups, validated by the same `@cms/strapi-schemas/auth` step schemas that
 * Strapi's `PUT /auth/profile` checks.
 */

export const LANGUAGE_LABELS: Record<ProfileLanguage, string> = { en: 'English', fr: 'Français', uk: 'Українська' }

const teamSizeLabel = (t: Translator, size: TeamSize) => t(`profile.teamSizes.${size}`)
const interestLabel = (t: Translator, interest: ProfileInterest) => t(`profile.interests.${interest}`)

/** The fields' labels in `t`'s language (for "check these fields" announcements). */
export function fieldLabels(t: Translator): Record<keyof ProfileForm, string> {
  const names = ['firstName', 'lastName', 'username', 'jobTitle', 'company', 'teamSize', 'language', 'newsletter', 'interests'] as const
  return Object.fromEntries(names.map((name) => [name, t(`profile.fields.${name}`)])) as Record<keyof ProfileForm, string>
}

/**
 * The form values of a session user (`''` for what is not set yet). The
 * language falls back to `fallbackLanguage`: pass `browserLanguage()` only
 * after mount (it differs between the server and the browser).
 */
export function profileFormValues(user: SessionUser, fallbackLanguage: ProfileLanguage = 'en'): ProfileForm {
  return {
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
    username: user.username,
    jobTitle: user.jobTitle ?? '',
    company: user.company ?? '',
    teamSize: user.teamSize ?? '',
    language: user.language ?? fallbackLanguage,
    newsletter: user.newsletter ?? false,
    interests: (user.interests ?? []).filter((value): value is ProfileInterest =>
      (PROFILE_INTERESTS as readonly string[]).includes(value),
    ),
  }
}

/** The site locale closest to the browser's, English otherwise. */
export function browserLanguage(): ProfileLanguage {
  if (typeof navigator === 'undefined') return 'en'
  const preferred = navigator.language.slice(0, 2).toLowerCase()
  return (PROFILE_LANGUAGES as readonly string[]).includes(preferred) ? (preferred as ProfileLanguage) : 'en'
}

/** `ada.lovelace` from the names: lower case, letters and digits only. */
export function suggestUsername(firstName: string, lastName: string) {
  const part = (value: string) =>
    value
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
  return [part(firstName), part(lastName)].filter(Boolean).join('.')
}

export function AboutFields({ form }: { form: UseFormReturn<ProfileAbout, object, ProfileAbout> }) {
  const t = useT()
  const suggest = () => {
    const { firstName, lastName } = form.getValues()
    const suggestion = suggestUsername(firstName, lastName)
    if (suggestion.length >= 3) form.setValue('username', suggestion, { shouldDirty: true, shouldValidate: true })
  }
  return (
    <>
      <TextField control={form.control} name="firstName" label={t('profile.fields.firstName')} autoComplete="given-name" required />
      <TextField control={form.control} name="lastName" label={t('profile.fields.lastName')} autoComplete="family-name" required />
      <div className="space-y-2 md:col-span-2">
        <TextField
          control={form.control}
          name="username"
          label={t('profile.fields.username')}
          autoComplete="username"
          description={t('profile.usernameHelp')}
          required
        />
        <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={suggest}>
          <Sparkles aria-hidden />
          {t('profile.suggest')}
        </Button>
      </div>
    </>
  )
}

export function WorkFields({ form }: { form: UseFormReturn<ProfileWork, object, ProfileWork> }) {
  const t = useT()
  return (
    <>
      <TextField
        control={form.control}
        name="jobTitle"
        label={t('profile.fields.jobTitle')}
        autoComplete="organization-title"
        placeholder={t('profile.jobTitlePlaceholder')}
      />
      <TextField control={form.control} name="company" label={t('profile.fields.company')} autoComplete="organization" placeholder={t('profile.companyPlaceholder')} />
      <SelectField
        control={form.control}
        name="teamSize"
        label={t('profile.fields.teamSize')}
        placeholder={t('profile.teamSizePlaceholder')}
        options={TEAM_SIZES.map((value) => ({ value, label: teamSizeLabel(t, value) }))}
      />
    </>
  )
}

export function PreferencesFields({ form }: { form: UseFormReturn<ProfilePreferences, object, ProfilePreferences> }) {
  const t = useT()
  return (
    <>
      <SelectField
        control={form.control}
        name="language"
        label={t('profile.fields.language')}
        placeholder={t('profile.languagePlaceholder')}
        options={PROFILE_LANGUAGES.map((value) => ({ value, label: LANGUAGE_LABELS[value] }))}
        required
      />
      <div className="md:col-span-2">
        <ChoiceChipsField
          control={form.control}
          name="interests"
          label={t('profile.fields.interests')}
          description={t('profile.interestsHelp')}
          options={PROFILE_INTERESTS.map((value) => ({ value, label: interestLabel(t, value) }))}
        />
      </div>
      <div className="md:col-span-2">
        <SwitchField
          control={form.control}
          name="newsletter"
          label={t('profile.fields.newsletter')}
          description={t('profile.newsletterHelp')}
        />
      </div>
    </>
  )
}

/** One line per step, for the review step and the account page, in `t`'s language. */
export const profileSummary = {
  about: (values: ProfileForm, t: Translator) => [`${values.firstName} ${values.lastName}`.trim() || t('profile.summary.noName'), `@${values.username}`],
  work: (values: ProfileForm, t: Translator) => {
    const line =
      values.jobTitle && values.company
        ? t('profile.summary.at', { title: values.jobTitle, company: values.company })
        : values.jobTitle || values.company
    return [line || t('profile.summary.notGiven'), values.teamSize ? teamSizeLabel(t, values.teamSize) : null].filter((v): v is string => Boolean(v))
  },
  preferences: (values: ProfileForm, t: Translator) => [
    LANGUAGE_LABELS[values.language] ?? values.language,
    values.interests.length ? t.list(values.interests.map((i) => interestLabel(t, i))) : t('profile.summary.noInterests'),
    values.newsletter ? t('profile.summary.newsletterYes') : t('profile.summary.newsletterNo'),
  ],
}
