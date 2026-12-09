/* eslint-disable @typescript-eslint/no-explicit-any -- faux client de test volontairement souple */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeDb, fakeClient, type FakeDb } from './helpers/fakeSupabase'
import {
    earnedTrustBadges, publicTrustBadges, normalizeTrustStats, salesProgress, TRUST_THRESHOLDS, EMPTY_TRUST_STATS, meetEligibility,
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
vi.mock('@/lib/brevo', () => ({ isBrevoConfigured: () => false, sendBrevoEmail: async () => ({ error: 'off' }) }))
vi.mock('@/lib/trustEmails', () => ({ metBadgeGrantedEmail: () => ({ subject: '', html: '' }) }))
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'

const { requestMeeting, cancelMeetingRequest, getMyTrustOverview } = await import('@/app/actions/trust')
const { adminSetTrustRequestStatus, adminRevokeMetBadge, adminListTrust } = await import('@/app/actions/trustAdmin')

const DAY = 86_400_000
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString()
let sales = 12

const V = 'vendor-1'
beforeEach(() => {
    db = makeDb({
        tables: {
            profiles: [
                { id: V, role: 'vendor', verification_status: 'verified', shop_name: 'Wax Shop', created_at: daysAgo(60) },
                { id: 'buyer', role: 'client' },
                { id: 'admin', role: 'admin' },
            ],
            vendor_trust_requests: [],
            vendor_trust_badges: [],
            trust_audit_log: [],
        },
        rpc: { get_vendor_trust_stats: () => [{ seller_id: V, completed_sales: sales, review_count: 1, average_rating: 5, met_badge: false, met_method: null }] },
    })
    sales = 12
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
        expect(ov).toMatchObject({ verified: true, stats: { completed_sales: 12, review_count: 1 }, meet: { eligible: true } })
    })
})

describe('rencontre : 10 ventes réussies et 1 mois', () => {
    it('règle de base', () => {
        expect(meetEligibility({ completedSales: 10, accountCreatedAt: daysAgo(31) }).eligible).toBe(true)
        expect(meetEligibility({ completedSales: 9, accountCreatedAt: daysAgo(90) })).toMatchObject({ eligible: false, salesRemaining: 1 })
        expect(meetEligibility({ completedSales: 50, accountCreatedAt: daysAgo(10) })).toMatchObject({ eligible: false, daysRemaining: 20 })
        expect(meetEligibility({ completedSales: 50, accountCreatedAt: null }).eligible).toBe(false)
    })
    it('le serveur refuse la demande avant 10 ventes', async () => {
        sales = 9
        db.user = { id: V }
        expect(await requestMeeting({ mode: 'video' })).toHaveProperty('error')
        expect(db.tables.vendor_trust_requests).toHaveLength(0)
    })
    it('le serveur refuse la demande avant 1 mois', async () => {
        db.tables.profiles[0].created_at = daysAgo(12)
        db.user = { id: V }
        expect(await requestMeeting({ mode: 'video' })).toHaveProperty('error')
        expect(db.tables.vendor_trust_requests).toHaveLength(0)
    })
})

describe('admin : statuts de la demande', () => {
    const open = () => db.tables.vendor_trust_requests.push({ id: 'r1', seller_id: V, mode: 'video', status: 'pending' })
    it('un vendeur ne peut pas utiliser les actions admin', async () => {
        open(); db.user = { id: V }
        expect(await adminSetTrustRequestStatus({ requestId: 'r1', status: 'approved' })).toHaveProperty('error')
        expect(await adminListTrust()).toHaveProperty('error')
        expect(db.tables.vendor_trust_badges).toHaveLength(0)
    })
    it('demandée → rencontre acceptée → faite : badge donné et tracé', async () => {
        open(); db.user = { id: 'admin' }
        expect(await adminSetTrustRequestStatus({ requestId: 'r1', status: 'scheduled', scheduledAt: '2026-12-20T10:00' })).toEqual({ success: true })
        expect(db.tables.vendor_trust_requests[0]).toMatchObject({ status: 'scheduled', handled_by: 'admin' })
        expect(db.tables.vendor_trust_badges).toHaveLength(0)
        expect(await adminSetTrustRequestStatus({ requestId: 'r1', status: 'approved' })).toMatchObject({ success: true })
        expect(db.tables.vendor_trust_requests[0].status).toBe('approved')
        expect(db.tables.vendor_trust_badges[0]).toMatchObject({ seller_id: V, badge: 'met', method: 'video', request_id: 'r1' })
        expect(db.tables.trust_audit_log.map((l: any) => l.action)).toEqual(['meeting_scheduled', 'met_badge_granted'])
    })
    it('demande déjà traitée : plus modifiable', async () => {
        db.tables.vendor_trust_requests.push({ id: 'r2', seller_id: V, mode: 'video', status: 'approved' })
        db.user = { id: 'admin' }
        expect(await adminSetTrustRequestStatus({ requestId: 'r2', status: 'refused', note: 'non' })).toHaveProperty('error')
    })
    it('refus : motif obligatoire', async () => {
        open(); db.user = { id: 'admin' }
        expect(await adminSetTrustRequestStatus({ requestId: 'r1', status: 'refused' })).toHaveProperty('error')
        expect(await adminSetTrustRequestStatus({ requestId: 'r1', status: 'refused', note: 'Produits non visibles' })).toEqual({ success: true })
        expect(db.tables.vendor_trust_requests[0]).toMatchObject({ status: 'refused', admin_note: 'Produits non visibles' })
    })
    it('retrait du badge : motif obligatoire et tracé', async () => {
        db.tables.vendor_trust_badges.push({ id: 'b1', seller_id: V, badge: 'met', revoked_at: null })
        db.user = { id: 'admin' }
        expect(await adminRevokeMetBadge('b1', '')).toHaveProperty('error')
        expect(await adminRevokeMetBadge('b1', 'Boutique fermée')).toEqual({ success: true })
        expect(db.tables.vendor_trust_badges[0]).toMatchObject({ revoke_reason: 'Boutique fermée', revoked_by: 'admin' })
        expect(db.tables.trust_audit_log[0]).toMatchObject({ action: 'met_badge_revoked' })
    })
})
