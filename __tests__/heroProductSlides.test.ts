import { describe, expect, it } from 'vitest'
import { isInternalHeroLink, pickHeroProducts, type HeroProductCandidate } from '@/lib/heroProductSlides'

const NOW = new Date('2026-12-28T12:00:00Z').getTime()
const daysAgo = (d: number) => new Date(NOW - d * 86400000).toISOString()
const empty = { recentViewers: new Map<string, number>(), recentOrders: new Map<string, number>(), ratings: new Map() }
const prod = (id: string, shop: string, age: number, extra: Partial<HeroProductCandidate> = {}): HeroProductCandidate => ({
    id, seller_id: shop, name: `Produit ${id}`, price: 5000, img: `https://x/${id}.jpg`, created_at: daysAgo(age), shop_label: `B${shop}`, city: 'Pointe-Noire', ...extra,
})

describe('pickHeroProducts', () => {
    it('une seule image par boutique, nouveautés puis produits aimés', () => {
        const list = [prod('a1', 'A', 1), prod('a2', 'A', 2), prod('b1', 'B', 3), prod('c1', 'C', 100), prod('d1', 'D', 200), prod('e1', 'E', 300)]
        const signals = { ...empty, recentOrders: new Map([['d1', 5]]) }
        const picks = pickHeroProducts(list, signals, 5, NOW)
        expect(picks.map(p => p.id).slice(0, 2)).toEqual(['a1', 'b1'])
        expect(picks[0].badge).toBe('new')
        expect(picks[2]).toMatchObject({ id: 'd1', badge: 'loved' })
        const shops = picks.map(p => list.find(x => x.id === p.id)!.seller_id)
        expect(new Set(shops).size).toBe(picks.length)
    })

    it('ignore les produits sans photo, sans prix ou en rupture', () => {
        const list = [prod('x', 'X', 1, { img: '', images_gallery: [] }), prod('y', 'Y', 1, { price: 0 }), prod('z', 'Z', 1, { has_stock: true, stock_quantity: 0 }), prod('ok', 'K', 50, { img: '', images_gallery: ['https://x/g.jpg'] })]
        const picks = pickHeroProducts(list, empty, 7, NOW)
        expect(picks.map(p => p.id)).toEqual(['ok'])
        expect(picks[0].img).toBe('https://x/g.jpg')
    })

    it('jamais vide tant qu’il existe un produit avec photo, et complète si peu de boutiques', () => {
        const list = [prod('a1', 'A', 100), prod('a2', 'A', 120), prod('a3', 'A', 140)]
        expect(pickHeroProducts(list, empty, 7, NOW)).toHaveLength(3)
    })

    it('la rotation des boutiques change selon le jour', () => {
        const list = 'ABCDEFGHIJ'.split('').map((s, i) => prod(`${s}1`, s, 100 + i))
        const day1 = pickHeroProducts(list, empty, 7, NOW).map(p => p.id).join()
        const day2 = pickHeroProducts(list, empty, 7, NOW + 86400000).map(p => p.id).join()
        const day3 = pickHeroProducts(list, empty, 7, NOW + 2 * 86400000).map(p => p.id).join()
        expect(new Set([day1, day2, day3]).size).toBeGreaterThan(1)
    })
})

describe('isInternalHeroLink', () => {
    it('garde les liens du site, écarte les exemples vers d’autres sites', () => {
        expect(isInternalHeroLink('/product/123')).toBe(true)
        expect(isInternalHeroLink('https://www.mayombe-market.com/store/1')).toBe(true)
        expect(isInternalHeroLink('https://mayombe.com/iphones')).toBe(false)
        expect(isInternalHeroLink('//evil.com')).toBe(false)
        expect(isInternalHeroLink('')).toBe(false)
    })
})
