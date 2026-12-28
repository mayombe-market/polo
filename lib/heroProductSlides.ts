/**
 * Carrousel d'accueil rempli automatiquement avec de VRAIS produits (fonction pure).
 * - 2 « Nouvel arrivage » (mis en ligne ces 14 derniers jours, les plus récents)
 * - 3 « Les clients adorent » (meilleur score Coup de cœur : visites, commandes, avis)
 * - le reste « Boutique à la une » : une boutique différente chaque jour (rotation équitable)
 * Une seule image par boutique, uniquement des produits avec photo. La sélection change chaque jour.
 */
import { trendScore, type RankSignals, type RankableProduct } from '@/lib/homeRanking'

export type HeroProductBadge = 'new' | 'loved' | 'shop'

export type HeroProductCandidate = RankableProduct & {
    name?: string | null
    price?: number | string | null
    images_gallery?: unknown
    promo_percentage?: number | null
    promo_start_date?: string | null
    promo_end_date?: string | null
    shop_label?: string | null
    city?: string | null
}

export type HeroProductPick = {
    id: string
    name: string
    price: number
    img: string
    shop: string | null
    city: string | null
    badge: HeroProductBadge
}

const DAY = 24 * 60 * 60 * 1000

export function firstPhoto(p: { img?: string | null; images_gallery?: unknown }): string | null {
    const main = typeof p.img === 'string' ? p.img.trim() : ''
    if (main) return main
    if (Array.isArray(p.images_gallery)) {
        const g = p.images_gallery.find(x => typeof x === 'string' && x.trim())
        if (typeof g === 'string') return g.trim()
    }
    return null
}

/** Prix réellement payé (promo en cours comprise). */
export function effectiveHeroPrice(p: HeroProductCandidate, now = Date.now()): number {
    const base = Number(p.price) || 0
    const pct = Number(p.promo_percentage) || 0
    if (pct <= 0) return base
    const start = p.promo_start_date ? new Date(p.promo_start_date).getTime() : -Infinity
    const end = p.promo_end_date ? new Date(p.promo_end_date).getTime() : -Infinity
    if (now < start || now > end) return base
    return Math.round(base * (1 - pct / 100))
}

/** Petit hachage stable : même ordre toute la journée, ordre différent le lendemain. */
function dayHash(key: string, dayKey: string): number {
    let h = 2166136261
    const s = `${dayKey}:${key}`
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i)
        h = Math.imul(h, 16777619)
    }
    return h >>> 0
}

export function pickHeroProducts(
    candidates: HeroProductCandidate[],
    signals: RankSignals,
    limit: number,
    now = Date.now(),
): HeroProductPick[] {
    if (limit <= 0) return []
    const dayKey = new Date(now).toISOString().slice(0, 10)
    const usable = candidates.filter(p => {
        if (!p.id || !firstPhoto(p) || !String(p.name ?? '').trim() || !(Number(p.price) > 0)) return false
        if (p.has_stock === true && p.stock_quantity != null && p.stock_quantity <= 0) return false
        return true
    })
    const shopOf = (p: HeroProductCandidate) => p.seller_id || `?${p.id}`
    const usedShops = new Set<string>()
    const picks: HeroProductPick[] = []
    const take = (p: HeroProductCandidate, badge: HeroProductBadge) => {
        usedShops.add(shopOf(p))
        picks.push({
            id: p.id,
            name: String(p.name).trim(),
            price: effectiveHeroPrice(p, now),
            img: firstPhoto(p)!,
            shop: p.shop_label?.trim() || null,
            city: p.city?.trim() || null,
            badge,
        })
    }
    const free = (p: HeroProductCandidate) => !usedShops.has(shopOf(p)) && !picks.some(x => x.id === p.id)

    // 1) Nouvel arrivage : 14 derniers jours, les plus récents d'abord
    const fresh = usable
        .filter(p => p.created_at && now - new Date(p.created_at).getTime() <= 14 * DAY)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    for (const p of fresh) {
        if (picks.length >= Math.min(2, limit)) break
        if (free(p)) take(p, 'new')
    }

    // 2) Les clients adorent : meilleur score (visites récentes, commandes, avis)
    const scored = usable
        .map(p => ({ p, s: trendScore(p, signals, now) }))
        .sort((a, b) => b.s - a.s)
        .map(x => x.p)
    const lovedTarget = Math.min(limit, picks.length + 3)
    for (const p of scored) {
        if (picks.length >= lovedTarget) break
        if (free(p)) take(p, 'loved')
    }

    // 3) Boutique à la une : l'ordre des boutiques change chaque jour, on montre leur meilleur produit
    const bestByShop = new Map<string, HeroProductCandidate>()
    for (const p of scored) if (!bestByShop.has(shopOf(p))) bestByShop.set(shopOf(p), p)
    const rotation = [...bestByShop.entries()].sort((a, b) => dayHash(a[0], dayKey) - dayHash(b[0], dayKey))
    for (const [, p] of rotation) {
        if (picks.length >= limit) break
        if (free(p)) take(p, 'shop')
    }

    // 4) Peu de boutiques : on complète avec d'autres produits (jamais d'image vide)
    for (const p of scored) {
        if (picks.length >= limit) break
        if (!picks.some(x => x.id === p.id)) take(p, 'loved')
    }
    return picks
}

/** Bannière admin pointant vers une vraie page du site (les exemples vers d'autres sites sont ignorés). */
export function isInternalHeroLink(link: string | null | undefined): boolean {
    const l = String(link ?? '').trim()
    if (!l) return false
    if (l.startsWith('/') && !l.startsWith('//')) return true
    try {
        const host = new URL(l).hostname.toLowerCase()
        return host === 'mayombe-market.com' || host.endsWith('.mayombe-market.com')
    } catch {
        return false
    }
}
