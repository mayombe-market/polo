/**
 * Vitrines de l'accueil (fonctions pures, données lues par app/(public)/marketplace/page.tsx) :
 * - « Nouvel arrivage » : produits des 14 derniers jours, 2 max par boutique
 * - « Les clients adorent » : podium des 3 meilleurs produits (vraies visites, commandes, avis), 3 boutiques différentes
 * - « Boutiques à la une » : boutiques vérifiées avec au moins 3 produits photographiés
 */
import { capPerShop, type RankSignals } from '@/lib/homeRanking'
import { effectiveHeroPrice, firstPhoto, type HeroProductCandidate } from '@/lib/heroProductSlides'

const DAY = 24 * 60 * 60 * 1000

/** Comptes d'essai du propriétaire : jamais dans « Boutiques à la une » (rien n'est supprimé). */
export const TEST_SHOP_IDS = new Set([
    '4ce3abe5-04b1-4f8b-ad19-5e2d62921767', // Arc-en-ciel
    'affca90a-4193-43db-857b-01e3e711da2d', // Mouamba
    '2478c9b0-2ee5-4942-94f1-c5809b830d4f', // ORLIE
    'b5d45e83-e169-4d33-bc80-1d36d8d1c9ab', // GuiGui
    '03595b73-6d3a-4713-89e7-cdc3cf32c52c', // Good good
])

export type ShowcaseCandidate = HeroProductCandidate & {
    description?: string | null
    avatar_url?: string | null
    verified?: boolean
}

export type ShowcaseProduct = {
    id: string
    name: string
    price: number
    img: string
    shop: string | null
    /** « Aujourd'hui », « Hier », « Il y a 3 jours » (calculé côté serveur) */
    addedLabel?: string
}

export type FeaturedShop = {
    id: string
    name: string
    city: string | null
    avatar: string | null
    productCount: number
    previews: string[]
}

function usable(p: ShowcaseCandidate): boolean {
    if (!p.id || !firstPhoto(p) || !String(p.name ?? '').trim() || !(Number(p.price) > 0)) return false
    if (p.has_stock === true && p.stock_quantity != null && p.stock_quantity <= 0) return false
    return true
}

function toShowcase(p: ShowcaseCandidate, now: number, addedLabel?: string): ShowcaseProduct {
    return {
        id: p.id,
        name: String(p.name).trim(),
        price: effectiveHeroPrice(p, now),
        img: firstPhoto(p)!,
        shop: p.shop_label?.trim() || null,
        ...(addedLabel ? { addedLabel } : {}),
    }
}

export function addedLabel(createdAt: string | null | undefined, now: number): string {
    if (!createdAt) return ''
    const startOfToday = new Date(now)
    startOfToday.setUTCHours(0, 0, 0, 0)
    const t = new Date(createdAt).getTime()
    if (t >= startOfToday.getTime()) return "Aujourd'hui"
    const days = Math.ceil((startOfToday.getTime() - t) / DAY)
    return days <= 1 ? 'Hier' : `Il y a ${days} jours`
}

/** Nouvel arrivage : 14 derniers jours, les plus récents d'abord, 2 max par boutique. */
export function pickNewArrivals(list: ShowcaseCandidate[], now = Date.now(), limit = 12): ShowcaseProduct[] {
    const fresh = list
        .filter(p => usable(p) && p.created_at && now - new Date(p.created_at).getTime() <= 14 * DAY)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    return capPerShop(fresh, limit, 2, false).picked.map(p => toShowcase(p, now, addedLabel(p.created_at, now)))
}

/** Intérêt réel d'un produit (sans bonus de nouveauté) : visiteurs récents, commandes, avis. */
export function interestScore(id: string, s: RankSignals): number {
    const viewers = s.recentViewers.get(id) ?? 0
    const orders = s.recentOrders.get(id) ?? 0
    const r = s.ratings.get(id)
    let score = viewers + orders * 8
    if (r && r.count > 0) score += (r.avg - 3) * Math.min(r.count, 10) * 2
    return score
}

/** Podium : les 3 produits qui intéressent le plus, de 3 boutiques différentes. Vide s'il n'y a pas 3 vrais candidats. */
export function pickPodium(list: ShowcaseCandidate[], s: RankSignals, now = Date.now()): ShowcaseProduct[] {
    const ranked = list
        .filter(usable)
        .map(p => ({ p, score: interestScore(p.id, s) }))
        .filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score || (Number(b.p.views_count) || 0) - (Number(a.p.views_count) || 0))
    const shops = new Set<string>()
    const out: ShowcaseProduct[] = []
    for (const { p } of ranked) {
        const shop = p.seller_id || `?${p.id}`
        if (shops.has(shop)) continue
        shops.add(shop)
        out.push(toShowcase(p, now))
        if (out.length === 3) break
    }
    return out.length === 3 ? out : []
}

function dayJitter(key: string, now: number): number {
    const s = `${new Date(now).toISOString().slice(0, 10)}:${key}`
    let h = 2166136261
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i)
        h = Math.imul(h, 16777619)
    }
    return 0.85 + ((h >>> 0) % 1000) / 1000 * 0.3 // entre 0,85 et 1,15
}

/** Boutiques à la une : vérifiées, ≥ 3 produits photographiés, hors comptes d'essai ; meilleures d'abord, ordre qui tourne un peu chaque jour. */
export function pickFeaturedShops(list: ShowcaseCandidate[], s: RankSignals, now = Date.now(), limit = 5): FeaturedShop[] {
    type Acc = { first: ShowcaseCandidate; items: ShowcaseCandidate[] }
    const byShop = new Map<string, Acc>()
    for (const p of list) {
        if (!p.seller_id || TEST_SHOP_IDS.has(p.seller_id) || !p.verified || !usable(p)) continue
        const acc = byShop.get(p.seller_id) ?? { first: p, items: [] }
        acc.items.push(p)
        byShop.set(p.seller_id, acc)
    }
    const shops = [...byShop.entries()]
        .filter(([, a]) => a.items.length >= 3 && a.first.shop_label?.trim())
        .map(([id, a]) => {
            const interest = a.items.reduce((sum, p) => sum + interestScore(p.id, s), 0)
            const goodSheets = a.items.filter(p =>
                Array.isArray(p.images_gallery) && p.images_gallery.length >= 2 && String(p.description ?? '').trim().length >= 30,
            ).length
            const score = (interest + goodSheets * 3 + Math.log2(1 + a.items.length) * 4) * dayJitter(id, now)
            const best = [...a.items].sort((x, y) => interestScore(y.id, s) - interestScore(x.id, s))
            return {
                score,
                shop: {
                    id,
                    name: a.first.shop_label!.trim(),
                    city: a.first.city?.trim() || null,
                    avatar: a.first.avatar_url?.trim() || null,
                    productCount: a.items.length,
                    previews: best.slice(0, 2).map(p => firstPhoto(p)!),
                } as FeaturedShop,
            }
        })
        .sort((a, b) => b.score - a.score)
    return shops.slice(0, limit).map(x => x.shop)
}
