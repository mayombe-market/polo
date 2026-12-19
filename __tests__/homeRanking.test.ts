import { describe, it, expect } from 'vitest'
import { capPerShop, rankTrends, countRecentViewers, countRecentOrders, aggregateRatings } from '@/lib/homeRanking'

const NOW = new Date('2026-12-19T12:00:00Z').getTime()
const daysAgo = (d: number) => new Date(NOW - d * 86400000).toISOString()
const empty = { recentViewers: new Map(), recentOrders: new Map(), ratings: new Map() }

describe('classement accueil', () => {
    it('2 produits max par boutique, le reste gardé pour plus tard', () => {
        const list = ['a', 'a', 'a', 'b', 'a', 'c'].map((s, i) => ({ id: String(i), seller_id: s }))
        const { picked, rest } = capPerShop(list, 4, 2, false)
        expect(picked.map(p => p.id)).toEqual(['0', '1', '3', '5'])
        expect(rest.map(p => p.id)).toEqual(['2', '4'])
    })

    it('complète avec le reste si pas assez de boutiques différentes', () => {
        const list = ['a', 'a', 'a'].map((s, i) => ({ id: String(i), seller_id: s }))
        expect(capPerShop(list, 3).picked).toHaveLength(3)
    })

    it("l'intérêt récent et les commandes passent devant les vues anciennes", () => {
        const old = { id: 'old', seller_id: 's1', views_count: 500, created_at: daysAgo(60), img: 'x' }
        const hot = { id: 'hot', seller_id: 's2', views_count: 5, created_at: daysAgo(40), img: 'x' }
        const s = { ...empty, recentViewers: new Map([['hot', 6]]), recentOrders: new Map([['hot', 1]]) }
        expect(rankTrends([old, hot], s, 2, NOW).map(p => p.id)).toEqual(['hot', 'old'])
    })

    it('une nouveauté a sa chance, un produit épuisé passe derrière', () => {
        const fresh = { id: 'new', seller_id: 's1', views_count: 0, created_at: daysAgo(1), img: 'x' }
        const out = { id: 'out', seller_id: 's2', views_count: 300, created_at: daysAgo(30), img: 'x', has_stock: true, stock_quantity: 0 }
        const mid = { id: 'mid', seller_id: 's3', views_count: 20, created_at: daysAgo(30), img: 'x' }
        expect(rankTrends([out, mid, fresh], empty, 3, NOW).map(p => p.id)).toEqual(['new', 'mid', 'out'])
    })

    it('compte un visiteur une seule fois, une commande une fois par produit, la moyenne des avis', () => {
        expect(countRecentViewers([
            { product_id: 'p', session_id: 'x' }, { product_id: 'p', session_id: 'x' }, { product_id: 'p', session_id: 'y' },
        ]).get('p')).toBe(2)
        expect(countRecentOrders([{ items: [{ id: 'p' }, { id: 'p' }, { id: 'q' }] }, { items: [], product_id: 'p' }]).get('p')).toBe(2)
        expect(aggregateRatings([{ product_id: 'p', rating: 5 }, { product_id: 'p', rating: 4 }]).get('p')).toEqual({ avg: 4.5, count: 2 })
    })
})
