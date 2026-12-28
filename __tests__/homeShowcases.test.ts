import { describe, expect, it } from 'vitest'
import { addedLabel, pickFeaturedShops, pickNewArrivals, pickPodium, TEST_SHOP_IDS, type ShowcaseCandidate } from '@/lib/homeShowcases'

const NOW = new Date('2026-12-28T15:00:00Z').getTime()
const ago = (d: number) => new Date(NOW - d * 86400000).toISOString()
const none = { recentViewers: new Map<string, number>(), recentOrders: new Map<string, number>(), ratings: new Map() }
const p = (id: string, shop: string, age: number, x: Partial<ShowcaseCandidate> = {}): ShowcaseCandidate => ({
    id, seller_id: shop, name: `P ${id}`, price: 1000, img: `https://x/${id}.jpg`, created_at: ago(age), shop_label: `Boutique ${shop}`, verified: true, ...x,
})

describe('pickNewArrivals', () => {
    it('14 derniers jours, plus récents d’abord, 2 max par boutique', () => {
        const list = [p('a1', 'A', 1), p('a2', 'A', 2), p('a3', 'A', 3), p('b1', 'B', 5), p('old', 'C', 30)]
        const out = pickNewArrivals(list, NOW)
        expect(out.map(x => x.id)).toEqual(['a1', 'a2', 'b1'])
        expect(out[0].addedLabel).toBe('Hier')
    })
    it('libellés de date', () => {
        expect(addedLabel(new Date(NOW - 3600000).toISOString(), NOW)).toBe("Aujourd'hui")
        expect(addedLabel(ago(4), NOW)).toBe('Il y a 4 jours')
    })
})

describe('pickPodium', () => {
    it('3 boutiques différentes, classées par intérêt réel', () => {
        const list = [p('a1', 'A', 100), p('a2', 'A', 100), p('b1', 'B', 100), p('c1', 'C', 100), p('d1', 'D', 100)]
        const s = { ...none, recentViewers: new Map([['a1', 10], ['a2', 9], ['b1', 3], ['c1', 1]]), recentOrders: new Map([['b1', 1]]) }
        expect(pickPodium(list, s, NOW).map(x => x.id)).toEqual(['b1', 'a1', 'c1'])
    })
    it('pas de podium sans 3 vrais candidats', () => {
        const list = [p('a1', 'A', 100), p('b1', 'B', 100), p('c1', 'C', 100)]
        expect(pickPodium(list, { ...none, recentViewers: new Map([['a1', 2]]) }, NOW)).toEqual([])
    })
})

describe('pickFeaturedShops', () => {
    it('vérifiées, ≥ 3 produits, sans comptes d’essai', () => {
        const test = [...TEST_SHOP_IDS][0]
        const list = [
            ...[1, 2, 3].map(i => p(`a${i}`, 'A', 50)),
            ...[1, 2].map(i => p(`b${i}`, 'B', 50)),
            ...[1, 2, 3].map(i => p(`c${i}`, 'C', 50, { verified: false })),
            ...[1, 2, 3].map(i => p(`t${i}`, test, 50)),
        ]
        const out = pickFeaturedShops(list, none, NOW)
        expect(out.map(s => s.id)).toEqual(['A'])
        expect(out[0]).toMatchObject({ productCount: 3, name: 'Boutique A' })
        expect(out[0].previews).toHaveLength(2)
    })
})
