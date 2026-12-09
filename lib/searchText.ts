/**
 * Outils de texte pour la recherche (mêmes règles que search_tokens côté SQL,
 * voir supabase-migration-recherche-intelligente.sql).
 */

const STOPWORDS = new Set([
    'de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'en', 'pour',
    'au', 'aux', 'avec', 'sur', 'par', 'dans', 'mon', 'ma', 'mes',
])

/** Minuscules, sans accents. */
export function normalizeSearchText(text: string): string {
    return String(text || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
}

/** Retire le pluriel simple : robes → robe, bijoux → bijou (mots de plus de 3 lettres). */
export function stemWord(word: string): string {
    if (word.length > 3 && (word.endsWith('s') || word.endsWith('x'))) return word.slice(0, -1)
    return word
}

/** Mots utiles d'une recherche : sans accents, sans petits mots, sans pluriel, sans doublons. */
export function searchTokens(query: string): string[] {
    const words = normalizeSearchText(String(query || '').slice(0, 200)).split(/[^a-z0-9]+/)
    const out: string[] = []
    for (const w of words) {
        if (w.length < 2 || STOPWORDS.has(w)) continue
        const t = stemWord(w)
        if (t && !out.includes(t)) out.push(t)
    }
    return out.slice(0, 8)
}

const ACCENT_CLASSES: Record<string, string> = {
    a: '[aàâäáã]',
    e: '[eéèêë]',
    i: '[iîïí]',
    o: '[oôöóõ]',
    u: '[uùûüú]',
    c: '[cç]',
    y: '[yÿ]',
    n: '[nñ]',
}

/**
 * Motif (expression régulière POSIX, insensible à la casse via « imatch ») qui trouve le mot
 * avec ou sans accents dans la base. Le mot ne contient que [a-z0-9] (voir searchTokens).
 */
export function accentInsensitivePattern(token: string): string {
    return token
        .replace(/[^a-z0-9]/g, '')
        .split('')
        .map(ch => ACCENT_CLASSES[ch] || ch)
        .join('')
}

/** Score simple d'un texte pour un mot (secours sans SQL). */
export function tokenScore(token: string, fields: { name?: string | null; shop?: string | null; cat?: string | null; desc?: string | null }): number {
    const has = (s?: string | null) => !!s && normalizeSearchText(s).includes(token)
    return (has(fields.name) ? 3 : 0) + (has(fields.shop) ? 2 : 0) + (has(fields.cat) ? 1.5 : 0) + (has(fields.desc) ? 0.5 : 0)
}
