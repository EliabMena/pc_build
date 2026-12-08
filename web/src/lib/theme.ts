/**
 * Preferencia de tema claro/oscuro (spec 3.1).
 *
 * La elección del usuario se guarda en el navegador; sin elección se sigue la
 * preferencia del sistema. El tema se aplica con la clase `dark` en `<html>`
 * antes del primer pintado para evitar un destello de tema incorrecto.
 */

/** Clave de `localStorage` donde se guarda la elección del usuario. */
export const THEME_STORAGE_KEY = 'pc-builder-tema'

/** Elección guardada: seguir al sistema o fijar un tema. */
export type ThemePreference = 'system' | 'light' | 'dark'

/** Tema efectivo aplicado al documento. */
export type ResolvedTheme = 'light' | 'dark'

const PREFERENCIAS: readonly ThemePreference[] = ['system', 'light', 'dark']

/** `true` si el valor es una preferencia de tema válida. */
export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && PREFERENCIAS.includes(value as ThemePreference)
}

/** Lee una preferencia de tema; cualquier valor inválido equivale a `system`. */
export function parseThemePreference(value: unknown): ThemePreference {
  return isThemePreference(value) ? value : 'system'
}

/** Tema efectivo según la preferencia y el sistema. */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light'
  }
  return preference
}

/** Siguiente tema explícito al alternar desde el tema efectivo actual. */
export function toggleTheme(current: ResolvedTheme): ResolvedTheme {
  return current === 'dark' ? 'light' : 'dark'
}

/** Etiqueta en español de la acción del botón de tema. */
export function themeToggleLabel(current: ResolvedTheme): string {
  return current === 'dark' ? 'Usar tema claro' : 'Usar tema oscuro'
}

/**
 * Script mínimo que aplica el tema guardado antes del primer pintado.
 *
 * Es una cadena porque se inserta en `<head>`; no usa módulos ni depende de
 * React. Si `localStorage` falla (modo privado), se sigue al sistema.
 */
export function themeInitScript(): string {
  return `(function(){try{var p=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var d=p==='dark'||(p!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`
}
