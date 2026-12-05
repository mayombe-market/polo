/**
 * Thème du site (source unique) : clair par défaut, sombre seulement si le visiteur le choisit.
 * Le choix est gardé dans localStorage « darkMode » et relu avant l'affichage (script dans app/layout.tsx).
 */
export const THEME_COLOR_LIGHT = '#ffffff'
export const THEME_COLOR_DARK = '#0f172a'

export function applyDarkMode(dark: boolean): void {
    document.documentElement.classList.toggle('dark', dark)
    try { localStorage.setItem('darkMode', String(dark)) } catch { /* navigation privée */ }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT)
}
