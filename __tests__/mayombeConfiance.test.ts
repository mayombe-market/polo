/* eslint-disable @typescript-eslint/no-explicit-any -- faux client de test volontairement souple */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeDb, fakeClient, type FakeDb } from './helpers/fakeSupabase'

/**
 * Mayombe Confiance — PR 1 : livraison par code (tous paiements) et avis clients.
 * Les server actions réelles sont exécutées sur une base en mémoire.
 */

let db: FakeDb

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/app/actions/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => fakeClient(db) }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => fakeClient(db) }))

process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-secret'
process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'

const { confirmDeliveryWithCode } = await import('@/app/actions/cod')
const { submitRating, replyToReview, flagReview, getMyRatedKeys } = await import('@/app/actions/ratings')
const { submitRatingWithToken, getRatingContext } = await import('@/lib/orderRatingServer')
const { ratingToken } = await import('@/lib/orderRatingLink')

const VENDOR_A = 'aaaaaaaa-0000-4000-8000-00000000000a'
const VENDOR_B = 'bbbbbbbb-0000-4000-8000-00000000000b'
const BUYER = 'cccccccc-0000-4000-8000-00000000000c'
const ORDER = '11111111-0000-4000-8000-000000000001'

function order(over: Record<string, any> = {}) {
    return {
        id: ORDER,
        status: 'shipped',
        payment_method: 'mobile_money',
        order_type: 'product',
        user_id: BUYER,
        client_confirmed: false,
        delivery_code: 'K7M2QP',
        items: [{ id: 'p1', name: 'Pagne', seller_id: VENDOR_A, quantity: 1 }],
        ...over,
    }
}

function setup(orderRow = order()) {
    db = makeDb({
        tables: {
            orders: [orderRow],
            profiles: [
                { id: VENDOR_A, role: 'vendor', loyalty_points: 0 },
                { id: VENDOR_B, role: 'vendor', loyalty_points: 0 },
                { id: BUYER, role: 'client', loyalty_points: 0 },
            ],
            ratings: [],
        },
        unique: { ratings: [['order_id', 'seller_id']] },
        rpc: {
            // Copie de la fonction SQL consume_delivery_code
            consume_delivery_code: ({ p_order_id, p_code }: any) => {
                const o = db.tables.orders.find(r => r.id === p_order_id)
                if (!o?.delivery_code || o.delivery_code.toUpperCase() !== String(p_code).trim().toUpperCase()) return false
                o.delivery_code = null
                o.payment_status = 'paid'
                return true
            },
        },
    })
}

const getOrder = () => db.tables.orders[0]

describe('Livraison validée par le code du client', () => {
    beforeEach(() => setup())

    it('commande Mobile Money : le bon code passe la commande « livrée »', async () => {
        db.user = { id: VENDOR_A }
        const res = await confirmDeliveryWithCode(ORDER, 'k7m2qp')
        expect(res).toEqual({ success: true })
        expect(getOrder().status).toBe('delivered')
        expect(getOrder().delivered_at).toBeTruthy()
    })

    it('mauvais code refusé, la commande reste « colis prêt »', async () => {
        db.user = { id: VENDOR_A }
        const res = await confirmDeliveryWithCode(ORDER, 'ZZZZZZ')
        expect(res).toHaveProperty('error')
        expect(getOrder().status).toBe('shipped')
    })

    it('le code ne sert qu’une fois', async () => {
        db.user = { id: VENDOR_A }
        await confirmDeliveryWithCode(ORDER, 'K7M2QP')
        const again = await confirmDeliveryWithCode(ORDER, 'K7M2QP')
        expect(again).toHaveProperty('error')
    })

    it('un autre vendeur ne peut pas valider la livraison', async () => {
        db.user = { id: VENDOR_B }
        const res = await confirmDeliveryWithCode(ORDER, 'K7M2QP')
        expect(res).toHaveProperty('error')
        expect(getOrder().status).toBe('shipped')
    })

    it('le client ne peut pas se valider lui-même', async () => {
        db.user = { id: BUYER }
        const res = await confirmDeliveryWithCode(ORDER, 'K7M2QP')
        expect(res).toHaveProperty('error')
        expect(getOrder().status).toBe('shipped')
    })

    it('commande en attente de paiement : impossible de la livrer', async () => {
        setup(order({ status: 'pending' }))
        db.user = { id: VENDOR_A }
        const res = await confirmDeliveryWithCode(ORDER, 'K7M2QP')
        expect(res).toHaveProperty('error')
        expect(getOrder().status).toBe('pending')
    })

    it('paiement à la livraison : toujours accepté', async () => {
        setup(order({ payment_method: 'cash', status: 'confirmed' }))
        db.user = { id: VENDOR_A }
        expect(await confirmDeliveryWithCode(ORDER, 'K7M2QP')).toEqual({ success: true })
        expect(getOrder().status).toBe('delivered')
    })
})

describe('Avis client depuis son espace', () => {
    it('refusé tant que la commande n’est pas livrée', async () => {
        setup(order({ status: 'shipped' }))
        db.user = { id: BUYER }
        const res = await submitRating({ orderId: ORDER, vendorRating: 5 })
        expect(res).toHaveProperty('error')
        expect(db.tables.ratings).toHaveLength(0)
    })

    it('refusé sur une commande annulée', async () => {
        setup(order({ status: 'cancelled' }))
        db.user = { id: BUYER }
        expect(await submitRating({ orderId: ORDER, vendorRating: 5 })).toHaveProperty('error')
    })

    it('refusé pour quelqu’un qui n’a pas passé la commande', async () => {
        setup(order({ status: 'delivered' }))
        db.user = { id: VENDOR_B }
        expect(await submitRating({ orderId: ORDER, vendorRating: 5 })).toHaveProperty('error')
        expect(db.tables.ratings).toHaveLength(0)
    })

    it('commande livrée : avis enregistré, rattaché au vendeur, note négative acceptée', async () => {
        setup(order({ status: 'delivered' }))
        db.user = { id: BUYER }
        const res = await submitRating({ orderId: ORDER, vendorRating: 1, comment: 'Colis abîmé' })
        expect(res).toMatchObject({ success: true, pointsEarned: 500 })
        expect(db.tables.ratings).toHaveLength(1)
        expect(db.tables.ratings[0]).toMatchObject({ seller_id: VENDOR_A, vendor_rating: 1, user_id: BUYER })
    })

    it('un seul avis par commande et par vendeur', async () => {
        setup(order({ status: 'delivered' }))
        db.user = { id: BUYER }
        await submitRating({ orderId: ORDER, vendorRating: 5 })
        const second = await submitRating({ orderId: ORDER, vendorRating: 5 })
        expect(second).toHaveProperty('error')
        expect(db.tables.ratings).toHaveLength(1)
    })

    it('un vendeur ne peut pas noter sa propre boutique', async () => {
        setup(order({ status: 'delivered', user_id: VENDOR_A }))
        db.user = { id: VENDOR_A }
        expect(await submitRating({ orderId: ORDER, vendorRating: 5 })).toHaveProperty('error')
    })

    it('multi-vendeurs : chaque boutique est notée séparément, livraison/plateforme une seule fois, points une seule fois', async () => {
        setup(order({
            status: 'delivered',
            items: [
                { id: 'p1', name: 'Pagne', seller_id: VENDOR_A, quantity: 1 },
                { id: 'p2', name: 'Savon', seller_id: VENDOR_B, quantity: 2 },
            ],
        }))
        db.user = { id: BUYER }
        expect(await submitRating({ orderId: ORDER, vendorRating: 5 })).toHaveProperty('error') // boutique à préciser
        const a = await submitRating({ orderId: ORDER, sellerId: VENDOR_A, vendorRating: 5, deliveryRating: 4, platformRating: 5 })
        const b = await submitRating({ orderId: ORDER, sellerId: VENDOR_B, vendorRating: 2, deliveryRating: 4, platformRating: 5 })
        expect(a).toMatchObject({ success: true, pointsEarned: 500 })
        expect(b).toMatchObject({ success: true, pointsEarned: 0 })
        const rows = db.tables.ratings
        expect(rows.map(r => [r.seller_id, r.vendor_rating])).toEqual([[VENDOR_A, 5], [VENDOR_B, 2]])
        expect(rows.filter(r => r.delivery_rating !== null)).toHaveLength(1)
        expect(rows.filter(r => r.platform_rating !== null)).toHaveLength(1)
        expect(db.tables.profiles.find(p => p.id === BUYER)?.loyalty_points).toBe(500)
        expect(await getMyRatedKeys([ORDER])).toEqual([`${ORDER}:${VENDOR_A}`, `${ORDER}:${VENDOR_B}`])
    })

    it('un vendeur ne peut pas être noté sur une commande où il n’a rien vendu', async () => {
        setup(order({ status: 'delivered' }))
        db.user = { id: BUYER }
        expect(await submitRating({ orderId: ORDER, sellerId: VENDOR_B, vendorRating: 1 })).toHaveProperty('error')
    })
})

describe('Avis depuis le QR code de l’étiquette', () => {
    it('refusé tant que la livraison n’est pas validée par le code', async () => {
        setup(order({ status: 'shipped' }))
        const token = ratingToken(ORDER)
        expect((await getRatingContext(token)).state).toBe('not_ready')
        expect(await submitRatingWithToken(token, { vendorRating: 5 })).toHaveProperty('error')
        expect(db.tables.ratings).toHaveLength(0)
    })

    it('commande livrée : un avis par vendeur, puis « déjà noté »', async () => {
        setup(order({ status: 'delivered' }))
        const token = ratingToken(ORDER)
        expect((await getRatingContext(token)).state).toBe('open')
        expect(await submitRatingWithToken(token, { vendorRating: 4 })).toEqual({ success: true })
        expect(db.tables.ratings[0]).toMatchObject({ seller_id: VENDOR_A, vendor_rating: 4 })
        expect((await getRatingContext(token)).state).toBe('already_rated')
        expect(await submitRatingWithToken(token, { vendorRating: 5 })).toHaveProperty('error')
        expect(db.tables.ratings).toHaveLength(1)
    })

    it('jeton falsifié refusé', async () => {
        setup(order({ status: 'delivered' }))
        expect(await submitRatingWithToken(`${ORDER}.faux`, { vendorRating: 5 })).toHaveProperty('error')
    })
})

describe('Réponse du vendeur et signalement', () => {
    beforeEach(() => {
        setup(order({ status: 'delivered' }))
        db.tables.ratings.push({ id: 'r1', order_id: ORDER, seller_id: VENDOR_A, user_id: BUYER, vendor_rating: 2, comment: 'Lent', status: 'published', flagged: false })
    })

    it('le vendeur concerné répond ; la note et le commentaire du client restent intacts', async () => {
        db.user = { id: VENDOR_A }
        expect(await replyToReview('r1', 'Désolé pour le retard, merci du retour.')).toEqual({ success: true })
        expect(db.tables.ratings[0]).toMatchObject({ vendor_reply: 'Désolé pour le retard, merci du retour.', vendor_rating: 2, comment: 'Lent' })
    })

    it('un autre vendeur ne peut pas répondre', async () => {
        db.user = { id: VENDOR_B }
        expect(await replyToReview('r1', 'Bonjour')).toHaveProperty('error')
        expect(db.tables.ratings[0].vendor_reply).toBeUndefined()
    })

    it('signalement : le vendeur peut signaler, l’avis reste affiché (seul l’admin modère)', async () => {
        db.user = { id: VENDOR_A }
        expect(await flagReview('r1', 'Ce client n’a jamais reçu de colis de ma part')).toEqual({ success: true })
        expect(db.tables.ratings[0]).toMatchObject({ flagged: true, status: 'published' })
    })

    it('un inconnu ne peut pas signaler', async () => {
        db.user = { id: VENDOR_B }
        expect(await flagReview('r1', 'Avis bizarre ici')).toHaveProperty('error')
        expect(db.tables.ratings[0].flagged).toBe(false)
    })
})
