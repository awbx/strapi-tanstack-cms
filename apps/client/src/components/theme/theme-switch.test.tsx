// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { I18nProvider } from '@/lib/i18n/use-t'
import { getThemeStore, THEME_STORAGE_KEY } from '@/lib/theme/theme'
import { ThemeSegmented, ThemeSwitch } from './theme-switch'

// The OS is dark; the page's one store reads it through matchMedia.
const media = new EventTarget() as EventTarget & { matches: boolean; media: string }
media.matches = true
beforeAll(() => {
  window.matchMedia = (() => media) as unknown as typeof window.matchMedia
})

beforeEach(() => {
  window.localStorage.clear()
  getThemeStore()!.setChoice('system')
})
afterEach(cleanup)

const html = () => document.documentElement

function openMenu() {
  const trigger = screen.getByRole('button', { name: /^Theme: / })
  fireEvent.keyDown(trigger, { key: 'Enter' })
  return screen.getByRole('menu')
}

describe('ThemeSwitch (navbar menu)', () => {
  it('announces the current choice and lists the three, the current one checked', () => {
    render(<ThemeSwitch />)
    expect(screen.getByRole('button', { name: 'Theme: System' })).toBeTruthy()
    const menu = openMenu()
    const items = within(menu).getAllByRole('menuitemradio')
    expect(items.map((i) => i.textContent)).toEqual(['Light', 'Dark', 'System'])
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
  })

  it('choosing Light stores it, applies it and updates the label', () => {
    render(<ThemeSwitch />)
    expect(html().classList.contains('dark')).toBe(true)
    fireEvent.click(within(openMenu()).getByRole('menuitemradio', { name: 'Light' }))
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
    expect(html().classList.contains('dark')).toBe(false)
    expect(html().style.colorScheme).toBe('light')
    expect(screen.getByRole('button', { name: 'Theme: Light' })).toBeTruthy()
  })

  it('choosing System removes the stored value', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light')
    act(() => getThemeStore()!.setChoice('light'))
    render(<ThemeSwitch />)
    fireEvent.click(within(openMenu()).getByRole('menuitemradio', { name: 'System' }))
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    expect(html().classList.contains('dark')).toBe(true)
  })

  it('follows the OS while on System, and another tab’s choice', () => {
    render(<ThemeSwitch />)
    act(() => {
      media.matches = false
      media.dispatchEvent(new Event('change'))
    })
    expect(html().classList.contains('dark')).toBe(false)
    act(() => {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'dark')
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'dark' }))
    })
    expect(screen.getByRole('button', { name: 'Theme: Dark' })).toBeTruthy()
    expect(html().classList.contains('dark')).toBe(true)
    media.matches = true
  })

  it('speaks French', () => {
    render(
      <I18nProvider locale="fr">
        <ThemeSwitch />
      </I18nProvider>,
    )
    const trigger = screen.getByRole('button', { name: 'Thème : Système' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(within(screen.getByRole('menu')).getAllByRole('menuitemradio').map((i) => i.textContent)).toEqual(['Clair', 'Sombre', 'Système'])
  })
})

describe('ThemeSegmented (mobile menu)', () => {
  it('is a labelled radio group with the current choice checked', () => {
    render(<ThemeSegmented />)
    const group = screen.getByRole('radiogroup', { name: 'Theme' })
    const radios = within(group).getAllByRole('radio')
    expect(radios.map((r) => r.textContent)).toEqual(['Light', 'Dark', 'System'])
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])

    fireEvent.click(within(group).getByRole('radio', { name: 'Dark' }))
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(within(group).getByRole('radio', { name: 'Dark' }).getAttribute('aria-checked')).toBe('true')
  })

  it('an arrow key moves to the next option and chooses it', async () => {
    render(<ThemeSegmented />)
    const dark = screen.getByRole('radio', { name: 'Dark' })
    act(() => getThemeStore()!.setChoice('light'))
    const light = screen.getByRole('radio', { name: 'Light' })
    light.focus()
    fireEvent.keyDown(light, { key: 'ArrowRight' })
    // Radix moves the focus on the next task.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(document.activeElement).toBe(dark)
    expect(dark.getAttribute('aria-checked')).toBe('true')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    fireEvent.keyUp(dark, { key: 'ArrowRight' })
  })
})
