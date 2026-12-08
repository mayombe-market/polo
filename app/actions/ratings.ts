'use server'

import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

async function getSupabase() {
    const cookieStore = await cookies()
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() { return cookieStore.getAll() },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value, options }) =>
                        cookieStore.set(name, value, options)
                    )
                },
            },
        }
    )
}

// Client confirme la réception de sa commande
export async function confirmReception(orderId: string) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { error: 'Non connecté' }

    // Vérifier que c'est bien la commande du client
    const { data: order } = await supabase
        .from('orders')
        .select('user_id, status, client_confirmed')
        .eq('id', orderId)
        .single()

    if (!order) return { error: 'Commande introuvable' }
    if (order.user_id !== user.id) return { error: 'Non autorisé' }
    if (order.status !== 'delivered') return { error: 'La commande n\'est pas encore livrée' }
    if (order.client_confirmed) return { error: 'Déjà confirmé' }

    const { error } = await supabase
        .from('orders')
        .update({
            client_confirmed: true,
            client_confirmed_at: new Date().toISOString()
        })
        .eq('id', orderId)

    if (error) return { error: error.message }
    return { success: true }
}

// Client signale qu'il n'a pas reçu (pour litige futur)
export async function reportNotReceived(orderId: string) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { error: 'Non connecté' }

    const { data: order } = await supabase
        .from('orders')
        .select('user_id, status')
        .eq('id', orderId)
        .single()

    if (!order) return { error: 'Commande introuvable' }
    if (order.user_id !== user.id) return { error: 'Non autorisé' }

    // Marquer la commande comme disputée
    const { error } = await supabase
        .from('orders')
        .update({ disputed: true })
        .eq('id', orderId)

    if (error) return { error: error.message }
    return { success: true, message: 'Signalement enregistré. Notre équipe va vous contacter.' }
}

function svc() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
    )
}

const orderSellerIds = (items: unknown): string[] =>
    [...new Set((Array.isArray(items) ? items : [])
        .map((i: { seller_id?: unknown } | null) => (typeof i?.seller_id === 'string' ? i.seller_id : null))
        .filter(Boolean))] as string[]

// Client soumet sa notation (un avis par commande ET par vendeur)
export async function submitRating(input: {
    orderId: string
    /** Vendeur noté (obligatoire si la commande contient plusieurs boutiques). */
    sellerId?: string
    vendorRating?: number
    vendorTags?: string[]
    deliveryRating?: number
    deliveryTags?: string[]
    platformRating?: number
    platformTags?: string[]
    comment?: string
}) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { error: 'Non connecté' }

    // Lecture côté serveur : la commande doit appartenir au client et être livrée
    const db = svc()
    const { data: order } = await db
        .from('orders')
        .select('user_id, status, items, client_confirmed')
        .eq('id', input.orderId)
        .maybeSingle()

    if (!order) return { error: 'Commande introuvable' }
    if (order.user_id !== user.id) return { error: 'Non autorisé' }
    if (order.status !== 'delivered') return { error: 'Vous pourrez noter dès que la commande sera livrée.' }

    const sellers = orderSellerIds(order.items)
    const sellerId = input.sellerId || (sellers.length === 1 ? sellers[0] : '')
    if (!sellerId || !sellers.includes(sellerId)) return { error: 'Choisissez la boutique à noter.' }
    if (sellerId === user.id) return { error: 'Vous ne pouvez pas noter votre propre boutique.' }

    // Valider les notes (1-5)
    const ratings = [input.vendorRating, input.deliveryRating, input.platformRating]
    for (const r of ratings) {
        if (r !== undefined && r !== null && (!Number.isInteger(r) || r < 1 || r > 5)) {
            return { error: 'Les notes doivent être entre 1 et 5.' }
        }
    }
    if (!input.vendorRating) return { error: 'Donnez une note au vendeur.' }
    const comment = String(input.comment || '').trim()
    if (comment.length > 1000) return { error: 'Commentaire trop long (1000 caractères max).' }

    // Livraison et plateforme : notées une seule fois par commande (pas de double comptage)
    const { data: existingRows } = await db.from('ratings').select('seller_id').eq('order_id', input.orderId)
    if ((existingRows || []).some(r => r.seller_id === sellerId)) return { error: 'Vous avez déjà noté cette boutique pour cette commande.' }
    const firstForOrder = (existingRows || []).length === 0

    const { error } = await db
        .from('ratings')
        .insert({
            order_id: input.orderId,
            user_id: user.id,
            seller_id: sellerId,
            vendor_rating: input.vendorRating,
            vendor_tags: input.vendorTags || [],
            delivery_rating: firstForOrder ? input.deliveryRating || null : null,
            delivery_tags: firstForOrder ? input.deliveryTags || [] : [],
            platform_rating: firstForOrder ? input.platformRating || null : null,
            platform_tags: firstForOrder ? input.platformTags || [] : [],
            comment,
        })

    if (error) {
        if (error.code === '23505') return { error: 'Vous avez déjà noté cette boutique pour cette commande.' }
        return { error: 'Impossible d’enregistrer votre avis. Réessayez.' }
    }

    if (!order.client_confirmed) {
        await db.from('orders')
            .update({ client_confirmed: true, client_confirmed_at: new Date().toISOString() })
            .eq('id', input.orderId)
    }

    // 500 points de fidélité, une seule fois par commande (quelle que soit la note)
    if (!firstForOrder) return { success: true, pointsEarned: 0, totalPoints: undefined }
    const { data: profile } = await db
        .from('profiles')
        .select('loyalty_points')
        .eq('id', user.id)
        .single()

    const currentPoints = profile?.loyalty_points || 0
    const { error: pointsError } = await db
        .from('profiles')
        .update({ loyalty_points: currentPoints + 500 })
        .eq('id', user.id)
        .eq('loyalty_points', currentPoints)

    // Si la mise à jour échoue (race condition), on ne bloque pas
    const totalPoints = pointsError ? currentPoints : currentPoints + 500
    return { success: true, pointsEarned: pointsError ? 0 : 500, totalPoints }
}

/** Boutiques déjà notées par le client, pour ses commandes. Clé : `${orderId}:${sellerId}`. */
export async function getMyRatedKeys(orderIds: string[]): Promise<string[]> {
    const ids = (orderIds || []).filter(id => typeof id === 'string').slice(0, 200)
    if (ids.length === 0) return []
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return []
    const { data } = await svc()
        .from('ratings')
        .select('order_id, seller_id')
        .eq('user_id', user.id)
        .in('order_id', ids)
    return (data || []).map(r => `${r.order_id}:${r.seller_id}`)
}

/** Le vendeur répond publiquement à un avis le concernant (il peut corriger sa réponse, jamais l'avis). */
export async function replyToReview(ratingId: string, reply: string): Promise<{ success: true } | { error: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const text = String(reply || '').trim()
    if (text.length < 2) return { error: 'Écrivez votre réponse.' }
    if (text.length > 1000) return { error: 'Réponse trop longue (1000 caractères max).' }

    const db = svc()
    const { data: rating } = await db.from('ratings').select('id, seller_id, status').eq('id', ratingId).maybeSingle()
    if (!rating || rating.seller_id !== user.id) return { error: 'Avis introuvable.' }
    if (rating.status !== 'published') return { error: 'Cet avis n’est plus affiché.' }

    const { error } = await db.from('ratings')
        .update({ vendor_reply: text, vendor_reply_at: new Date().toISOString() })
        .eq('id', ratingId)
        .eq('seller_id', user.id)
    if (error) return { error: 'Impossible d’enregistrer la réponse. Réessayez.' }
    return { success: true }
}

/** Signaler un avis abusif ou frauduleux : seule l'administration peut ensuite le masquer. */
export async function flagReview(ratingId: string, reason: string): Promise<{ success: true } | { error: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const text = String(reason || '').trim()
    if (text.length < 5) return { error: 'Expliquez en quelques mots pourquoi cet avis pose problème.' }
    if (text.length > 500) return { error: 'Explication trop longue (500 caractères max).' }

    const db = svc()
    const { data: rating } = await db.from('ratings').select('id, seller_id, user_id, flagged').eq('id', ratingId).maybeSingle()
    if (!rating || (rating.seller_id !== user.id && rating.user_id !== user.id)) return { error: 'Avis introuvable.' }
    if (rating.flagged) return { success: true }

    const { error } = await db.from('ratings')
        .update({ flagged: true, flag_reason: text, flagged_at: new Date().toISOString(), flagged_by: user.id })
        .eq('id', ratingId)
    if (error) return { error: 'Impossible d’envoyer le signalement. Réessayez.' }
    return { success: true }
}

// Récupérer la notation d'une commande
export async function getOrderRating(orderId: string) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { rating: null }

    const { data: rating } = await supabase
        .from('ratings')
        .select('*')
        .eq('order_id', orderId)
        .eq('user_id', user.id)
        .single()

    return { rating: rating ? JSON.parse(JSON.stringify(rating)) : null }
}

// Récupérer les points de fidélité du client
export async function getLoyaltyPoints() {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) return { points: 0 }

    const { data: profile } = await supabase
        .from('profiles')
        .select('loyalty_points')
        .eq('id', user.id)
        .single()

    return { points: profile?.loyalty_points || 0 }
}
