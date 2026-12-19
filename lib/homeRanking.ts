/**
 * Classement de la page d'accueil (« Coup de cœur ») et règle « 2 produits max par boutique ».
 * Fonctions pures : les données sont lues par app/(public)/marketplace/page.tsx.
 */

export type RankSignals = {
    /** Visiteurs différents ayant ouvert la fiche ces 14 derniers jours */
    recentViewers: Map<string, number>
    /** Commandes (non refusées/annulées) contenant le produit, 30 derniers jours */
    recentOrders: Map<string, number>
    /** Vrais avis clients : moyenne et nombre */
    ratings: Map<string, { avg: number; count: number }>
}

export type RankableProduct = {
    id: string
    seller_id?: string | null
    created_at?: string | null
    views_count?: number | null
    img?: string | null
    has_stock?: boolean | null
    stock_quantity?: number | null
}

const DAY = 24 * 60 * 60 * 1000

/** Score « Coup de cœur » : ce qui intéresse les clients maintenant, avec une chance pour les nouveautés. */
export function trendScore(p: RankableProduct, s: RankSignals, now = Date.now()): number {
    const viewers = s.recentViewers.get(p.id) ?? 0
    const orders = s.recentOrders.get(p.id) ?? 0
    const r = s.ratings.get(p.id)
    const ageDays = p.created_at ? Math.max(0, (now - new Date(p.created_at).getTime()) / DAY) : 999
    let score = viewers + orders * 8
    // Avis : au-dessus de 3 étoiles ça aide, en dessous ça pénalise (plus il y a d'avis, plus ça compte)
    if (r && r.count > 0) score += (r.avg - 3) * Math.min(r.count, 10) * 2
    // Nouveauté : jusqu'à +6 le jour de la mise en ligne, 0 après 14 jours
    if (ageDays < 14) score += 6 * (1 - ageDays / 14)
    // Popularité historique : petit poids seulement (sinon toujours les mêmes produits)
    score += Math.log2(1 + Math.max(0, p.views_count ?? 0)) * 0.5
    if (!p.img || !String(p.img).trim()) score -= 5
    if (p.has_stock === true && p.stock_quantity != null && p.stock_quantity <= 0) score -= 20
    return score
}

/**
 * Garde l'ordre donné mais au plus `maxPerShop` produits par boutique.
 * Renvoie la sélection (≤ limit) et le reste (dans l'ordre), pour l'afficher plus tard.
 * Si la règle ne permet pas de remplir `limit`, on complète avec le reste (mieux qu'une rangée vide).
 */
export function capPerShop<T extends { seller_id?: string | null }>(
    list: T[],
    limit: number,
    maxPerShop = 2,
    fill = true,
): { picked: T[]; rest: T[] } {
    const perShop = new Map<string, number>()
    const picked: T[] = []
    const rest: T[] = []
    for (const p of list) {
        const key = p.seller_id || '?'
        const n = perShop.get(key) ?? 0
        if (picked.length < limit && n < maxPerShop) {
            picked.push(p)
            perShop.set(key, n + 1)
        } else {
            rest.push(p)
        }
    }
    if (fill) while (picked.length < limit && rest.length > 0) picked.push(rest.shift()!)
    return { picked, rest }
}

/** Classe les candidats pour « Coup de cœur » : meilleur score d'abord, 2 par boutique au plus. */
export function rankTrends<T extends RankableProduct>(candidates: T[], s: RankSignals, limit: number, now = Date.now()): T[] {
    const sorted = candidates
        .map(p => ({ p, score: trendScore(p, s, now) }))
        .sort((a, b) => b.score - a.score || String(b.p.created_at ?? '').localeCompare(String(a.p.created_at ?? '')))
        .map(x => x.p)
    return capPerShop(sorted, limit).picked
}

/** Compte les visiteurs différents par produit (un même visiteur qui recharge compte une fois). */
export function countRecentViewers(events: Array<{ product_id: string | null; session_id: string | null }>): Map<string, number> {
    const seen = new Map<string, Set<string>>()
    for (const e of events) {
        if (!e.product_id) continue
        const set = seen.get(e.product_id) ?? new Set<string>()
        set.add(e.session_id || `anon-${set.size}`)
        seen.set(e.product_id, set)
    }
    return new Map([...seen].map(([id, set]) => [id, set.size]))
}

/** Nombre de commandes par produit (une commande compte une fois par produit). */
export function countRecentOrders(orders: Array<{ items?: unknown; product_id?: string | null }>): Map<string, number> {
    const out = new Map<string, number>()
    for (const o of orders) {
        const ids = new Set<string>()
        if (Array.isArray(o.items)) {
            for (const it of o.items) {
                const id = it && typeof it === 'object' ? (it as { id?: unknown; product_id?: unknown }).product_id ?? (it as { id?: unknown }).id : null
                if (typeof id === 'string' && id) ids.add(id)
            }
        }
        if (o.product_id) ids.add(o.product_id)
        for (const id of ids) out.set(id, (out.get(id) ?? 0) + 1)
    }
    return out
}

/** Moyenne et nombre d'avis par produit. */
export function aggregateRatings(rows: Array<{ product_id: string | null; rating: number | null }>): Map<string, { avg: number; count: number }> {
    const acc = new Map<string, { sum: number; count: number }>()
    for (const r of rows) {
        if (!r.product_id || typeof r.rating !== 'number' || r.rating < 1 || r.rating > 5) continue
        const a = acc.get(r.product_id) ?? { sum: 0, count: 0 }
        a.sum += r.rating
        a.count++
        acc.set(r.product_id, a)
    }
    return new Map([...acc].map(([id, a]) => [id, { avg: a.sum / a.count, count: a.count }]))
}
