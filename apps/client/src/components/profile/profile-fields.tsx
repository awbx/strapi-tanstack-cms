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

/*
 * The profile's fields, one group per step of the "complete your profile"
 * flow. The flow and the account page's Profile section render the same
 * groups, validated by the same `@cms/strapi-schemas/auth` step schemas that
 * Strapi's `PUT /auth/profile` checks.
 */

export const LANGUAGE_LABELS: Record<ProfileLanguage, string> = { en: 'English', fr: 'Français', uk: 'Українська' }

export const TEAM_SIZE_LABELS: Record<TeamSize, string> = {
  solo: 'Just me',
  small: '2–10 people',
  medium: '11–50 people',
  large: '51–250 people',
  enterprise: 'More than 250',
}

export const INTEREST_LABELS: Record<ProfileInterest, string> = {
  technology: 'Technology',
  business: 'Business',
  community: 'Community',
}

export const FIELD_LABELS: Record<keyof ProfileForm, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  username: 'Username',
  jobTitle: 'Job title',
  company: 'Company',
  teamSize: 'Team size',
  language: 'Language',
  newsletter: 'Newsletter',
  interests: 'Interests',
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
  const suggest = () => {
    const { firstName, lastName } = form.getValues()
    const suggestion = suggestUsername(firstName, lastName)
    if (suggestion.length >= 3) form.setValue('username', suggestion, { shouldDirty: true, shouldValidate: true })
  }
  return (
    <>
      <TextField control={form.control} name="firstName" label="First name" autoComplete="given-name" required />
      <TextField control={form.control} name="lastName" label="Last name" autoComplete="family-name" required />
      <div className="space-y-2 md:col-span-2">
        <TextField
          control={form.control}
          name="username"
          label="Username"
          autoComplete="username"
          description="How you appear on Acme. It must be unique."
          required
        />
        <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={suggest}>
          <Sparkles aria-hidden />
          Suggest one from my name
        </Button>
      </div>
    </>
  )
}

export function WorkFields({ form }: { form: UseFormReturn<ProfileWork, object, ProfileWork> }) {
  return (
    <>
      <TextField control={form.control} name="jobTitle" label="Job title" autoComplete="organization-title" placeholder="e.g. Product designer" />
      <TextField control={form.control} name="company" label="Company" autoComplete="organization" placeholder="e.g. Acme" />
      <SelectField
        control={form.control}
        name="teamSize"
        label="Team size"
        placeholder="Choose a size"
        options={TEAM_SIZES.map((value) => ({ value, label: TEAM_SIZE_LABELS[value] }))}
      />
    </>
  )
}

export function PreferencesFields({ form }: { form: UseFormReturn<ProfilePreferences, object, ProfilePreferences> }) {
  return (
    <>
      <SelectField
        control={form.control}
        name="language"
        label="Language"
        placeholder="Choose a language"
        options={PROFILE_LANGUAGES.map((value) => ({ value, label: LANGUAGE_LABELS[value] }))}
        required
      />
      <div className="md:col-span-2">
        <ChoiceChipsField
          control={form.control}
          name="interests"
          label="Interests"
          description="We will put articles and events on these first."
          options={PROFILE_INTERESTS.map((value) => ({ value, label: INTEREST_LABELS[value] }))}
        />
      </div>
      <div className="md:col-span-2">
        <SwitchField
          control={form.control}
          name="newsletter"
          label="Newsletter"
          description="One email a month with the best of Acme. If your address is not verified yet, we email you a link to confirm. Unsubscribe at any time."
        />
      </div>
    </>
  )
}

/** One line per step, for the review step and the account page. */
export const profileSummary = {
  about: (values: ProfileForm) => [`${values.firstName} ${values.lastName}`.trim() || 'No name yet', `@${values.username}`],
  work: (values: ProfileForm) => {
    const line = [values.jobTitle, values.company].filter(Boolean).join(' at ')
    return [line || 'Not given', values.teamSize ? TEAM_SIZE_LABELS[values.teamSize] : null].filter((v): v is string => Boolean(v))
  },
  preferences: (values: ProfileForm) => [
    LANGUAGE_LABELS[values.language] ?? values.language,
    values.interests.length ? values.interests.map((i) => INTEREST_LABELS[i]).join(', ') : 'No interests picked',
    values.newsletter ? 'Newsletter: yes' : 'Newsletter: no',
  ],
}
