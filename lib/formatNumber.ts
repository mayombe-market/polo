/**
 * Nombres à la française avec un espace bien visible : 2 500, 15 000, 1 250 000, 12,5.
 * `toLocaleString('fr-FR')` met une espace « fine » (U+202F) qui disparaît presque
 * dans les polices grasses/serrées sur iPhone (« 2500 FCFA »). Ici : espace insécable normale.
 * Même arrondi que toLocaleString (3 décimales max). Valeur absente → '' (comme `x?.toLocaleString()`).
 */
export function formatNumber(value: number | string | null | undefined): string {
    if (value == null || value === '') return ''
    const num = Number(value)
    if (!Number.isFinite(num)) return ''
    const rounded = Math.round(Math.abs(num) * 1000) / 1000
    const [int, dec] = String(rounded).split('.')
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
    return (num < 0 && rounded !== 0 ? '-' : '') + grouped + (dec ? `,${dec}` : '')
}
