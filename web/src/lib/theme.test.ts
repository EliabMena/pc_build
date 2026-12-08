import { describe, expect, test } from 'bun:test'
import {
  THEME_STORAGE_KEY,
  isThemePreference,
  parseThemePreference,
  resolveTheme,
  themeInitScript,
  themeToggleLabel,
  toggleTheme,
} from './theme'

describe('preferencia de tema', () => {
  test('reconoce solo las preferencias válidas', () => {
    expect(isThemePreference('system')).toBe(true)
    expect(isThemePreference('light')).toBe(true)
    expect(isThemePreference('dark')).toBe(true)
    expect(isThemePreference('auto')).toBe(false)
    expect(isThemePreference(null)).toBe(false)
  })

  test('un valor desconocido equivale a seguir al sistema', () => {
    expect(parseThemePreference('oscuro')).toBe('system')
    expect(parseThemePreference(undefined)).toBe('system')
    expect(parseThemePreference('dark')).toBe('dark')
  })

  test('la preferencia del sistema se resuelve con el medio', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  test('alternar cambia al tema contrario y la etiqueta lo describe', () => {
    expect(toggleTheme('dark')).toBe('light')
    expect(toggleTheme('light')).toBe('dark')
    expect(themeToggleLabel('dark')).toBe('Usar tema claro')
    expect(themeToggleLabel('light')).toBe('Usar tema oscuro')
  })

  test('el script inicial usa la clave guardada y la clase dark', () => {
    const script = themeInitScript()
    expect(script).toContain(THEME_STORAGE_KEY)
    expect(script).toContain("classList.toggle('dark'")
    expect(script).toContain('prefers-color-scheme: dark')
  })
})
