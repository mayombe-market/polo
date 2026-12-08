/* eslint-disable @typescript-eslint/no-explicit-any -- faux client de test volontairement souple */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeDb, fakeClient, type FakeDb } from './helpers/fakeSupabase'
import {
    earnedTrustBadges, publicTrustBadges, normalizeTrustStats, salesProgress, TRUST_THRESHOLDS, EMPTY_TRUST_STATS,
} from '@/lib/trustBadges'

/** Mayombe Confiance — PR 2 : règles des badges et demande de rencontre. */

const stats = (over: Partial<typeof EMPTY_TRUST_STATS> = {}) => ({ ...EMPTY_TRUST_STATS, ...over })
const earned = (verified: boolean, over = {}) => earnedTrustBadges({ verified, stats: stats(over) })

describe('badges automatiques et manuels', () => {
    it('identité vérifiée : uniquement si la vérification existante est validée', () => {
        expect(earned(true)).toContain('verified')
        expect(earned(false)).not.toContain('verified')
    })
    it('rencontré par Mayombe : uniquement après validation admin (badge actif en base)', () => {
        expect(earned(false, { met_badge: true, met_method: 'video' })).toContain('met')
        expect(earned(false, { met_badge: false })).not.toContain('met')
    })
    it('4 ventes : pas de badge ; 5 ventes : badge « 5 ventes réussies »', () => {
        expect(earned(false, { completed_sales: 4 })).not.toContain('sales_5')
        expect(earned(false, { completed_sales: 5 })).toContain('sales_5')
    })
    it('20 ventes : pas encore « Vendeur expérimenté » ; 21 ventes : oui', () => {
        expect(earned(false, { completed_sales: 20 })).not.toContain('sales_21')
        expect(earned(false, { completed_sales: 21 })).toContain('sales_21')
        expect(TRUST_THRESHOLDS.salesExperienced).toBe(21)
    })
    it('excellence client : 10 avis et 4,5/5 minimum', () => {
        expect(earned(false, { review_count: 10, average_rating: 4.5 })).toContain('excellence')
        expect(earned(false, { review_count: 9, average_rating: 5 })).not.toContain('excellence')
        expect(earned(false, { review_count: 30, average_rating: 4.4 })).not.toContain('excellence')
    })
    it('excellence retirée automatiquement si la note baisse', () => {
        expect(earned(false, { review_count: 12, average_rating: 4.6 })).toContain('excellence')
        expect(earned(false, { review_count: 13, average_rating: 4.3 })).not.toContain('excellence')
    })
    it('badges cumulables ; en public « Vendeur expérimenté » remplace « 5 ventes »', () => {
        const all = { completed_sales: 25, review_count: 10, average_rating: 4.8, met_badge: true }
        expect(earned(true, all)).toEqual(['verified', 'met', 'sales_5', 'sales_21', 'excellence'])
        expect(publicTrustBadges({ verified: true, stats: stats(all) })).toEqual(['verified', 'met', 'sales_21', 'excellence'])
    })
    it('données en base incomplètes ou invalides → zéro, jamais de badge par erreur', () => {
        expect(normalizeTrustStats(null)).toEqual(EMPTY_TRUST_STATS)
        expect(normalizeTrustStats({ completed_sales: '7', average_rating: '4.666', met_badge: 'true' as any, met_method: 'autre' as any }))
            .toEqual({ completed_sales: 7, review_count: 0, average_rating: 4.7, met_badge: false, met_method: null })
    })
    it('progression : « plus que N ventes »', () => {
        expect(salesProgress(1, 5)).toEqual({ remaining: 4, ratio: 0.2, done: false })
        expect(salesProgress(21, 21)).toEqual({ remaining: 0, ratio: 1, done: true })
    })
})

// ─── Demande de rencontre (server actions réelles sur base en mémoire) ──────
let db: FakeDb
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/app/actions/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => fakeClient(db) }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient(db) }))
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'

const { requestMeeting, cancelMeetingRequest, getMyTrustOverview } = await import('@/app/actions/trust')

const V = 'vendor-1'
beforeEach(() => {
    db = makeDb({
        tables: {
            profiles: [
                { id: V, role: 'vendor', verification_status: 'verified', shop_name: 'Wax Shop' },
                { id: 'buyer', role: 'client' },
                { id: 'admin', role: 'admin' },
            ],
            vendor_trust_requests: [],
            vendor_trust_badges: [],
        },
        rpc: { get_vendor_trust_stats: () => [{ seller_id: V, completed_sales: 3, review_count: 1, average_rating: 5, met_badge: false, met_method: null }] },
    })
    // Index « une seule demande ouverte par vendeur »
    db.unique.vendor_trust_requests = [['seller_id', 'status']]
})

describe('demande de rencontre', () => {
    it('un vendeur peut demander une rencontre en vidéo', async () => {
        db.user = { id: V }
        expect(await requestMeeting({ mode: 'video', note: 'Le soir' })).toEqual({ success: true })
        expect(db.tables.vendor_trust_requests[0]).toMatchObject({ seller_id: V, mode: 'video', vendor_note: 'Le soir' })
    })
    it('pas deux demandes en cours', async () => {
        db.user = { id: V }
        db.tables.vendor_trust_requests.push({ id: 'r0', seller_id: V, mode: 'in_person', status: 'pending' })
        expect(await requestMeeting({ mode: 'in_person' })).toHaveProperty('error')
    })
    it('un client ne peut pas demander le badge', async () => {
        db.user = { id: 'buyer' }
        expect(await requestMeeting({ mode: 'video' })).toHaveProperty('error')
        expect(db.tables.vendor_trust_requests).toHaveLength(0)
    })
    it('déjà badgé : pas de nouvelle demande', async () => {
        db.user = { id: V }
        db.tables.vendor_trust_badges.push({ id: 'b1', seller_id: V, badge: 'met', revoked_at: null })
        expect(await requestMeeting({ mode: 'video' })).toHaveProperty('error')
    })
    it('le vendeur annule sa demande en attente, pas celle d’un autre', async () => {
        db.tables.vendor_trust_requests.push({ id: 'r1', seller_id: V, mode: 'video', status: 'pending' })
        db.user = { id: 'buyer' }
        expect(await cancelMeetingRequest('r1')).toHaveProperty('error')
        db.user = { id: V }
        expect(await cancelMeetingRequest('r1')).toEqual({ success: true })
        expect(db.tables.vendor_trust_requests[0].status).toBe('cancelled')
    })
    it('vue d’ensemble : badges calculés, rien de modifiable par le vendeur', async () => {
        db.user = { id: V }
        const ov = await getMyTrustOverview()
        expect(ov).toMatchObject({ verified: true, stats: { completed_sales: 3, review_count: 1 } })
    })
})
