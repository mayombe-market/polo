'use server'

import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import {
    DELIVERY_LIMITS,
    legacyVendorDeliveryFee,
    type VendorDeliveryOption,
} from '@/lib/vendorDelivery'
import { computeCartDelivery, type CartDeliveryQuote } from '@/lib/vendorDeliveryServer'
import { formatNumber } from '@/lib/formatNumber'

function svc() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
}

async function getSupabase() {
    const cookieStore = await cookies()
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
    )
}

const MISSING_COLUMNS_MESSAGE =
    "Les réglages de livraison ne sont pas encore activés sur la plateforme. Réessayez un peu plus tard."

export interface VendorDeliverySettingsView {
    delivery_option: VendorDeliveryOption | null
    delivery_base_fee: number | null
    delivery_fee_per_km: number | null
    delivers_intercity: boolean
    intercity_delivery_fee: number | null
    city: string | null
    latitude: number | null
    longitude: number | null
    /** false tant que la migration SQL n'est pas appliquée */
    available: boolean
}

async function requireVendor(): Promise<{ error: string } | { userId: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'vendor') return { error: 'Accès réservé aux vendeurs' }
    return { userId: user.id }
}

export async function getVendorDeliverySettings(): Promise<VendorDeliverySettingsView | { error: string }> {
    const auth = await requireVendor()
    if ('error' in auth) return { error: auth.error }

    const { data, error } = await svc()
        .from('profiles')
        .select('city, latitude, longitude, delivery_option, delivery_base_fee, delivery_fee_per_km, delivers_intercity, intercity_delivery_fee')
        .eq('id', auth.userId)
        .single()

    if (error?.code === '42703') {
        // Colonnes pas encore créées : on affiche quand même la ville et la position
        const { data: base } = await svc()
            .from('profiles')
            .select('city, latitude, longitude')
            .eq('id', auth.userId)
            .single()
        return {
            delivery_option: null,
            delivery_base_fee: null,
            delivery_fee_per_km: null,
            delivers_intercity: false,
            intercity_delivery_fee: null,
            city: base?.city ?? null,
            latitude: base?.latitude ?? null,
            longitude: base?.longitude ?? null,
            available: false,
        }
    }
    if (error || !data) return { error: 'Impossible de charger vos réglages de livraison.' }

    const option = data.delivery_option
    return {
        delivery_option: option === 'free' || option === 'per_km' || option === 'none' ? option : null,
        delivery_base_fee: data.delivery_base_fee ?? null,
        delivery_fee_per_km: data.delivery_fee_per_km ?? null,
        delivers_intercity: !!data.delivers_intercity,
        intercity_delivery_fee: data.intercity_delivery_fee ?? null,
        city: data.city ?? null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        available: true,
    }
}

function intInRange(v: unknown, max: number): number | null | 'invalid' {
    if (v === null || v === undefined || v === '') return null
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0 || n > max) return 'invalid'
    return n
}

export async function updateVendorDeliverySettings(input: {
    delivery_option: VendorDeliveryOption
    delivery_base_fee?: number | null
    delivery_fee_per_km?: number | null
    delivers_intercity?: boolean
    intercity_delivery_fee?: number | null
}): Promise<{ success: true } | { error: string }> {
    const auth = await requireVendor()
    if ('error' in auth) return { error: auth.error }

    const option = input.delivery_option
    if (option !== 'free' && option !== 'per_km' && option !== 'none') {
        return { error: 'Choisissez un mode de livraison.' }
    }

    const base = intInRange(input.delivery_base_fee, DELIVERY_LIMITS.baseFeeMax)
    const perKm = intInRange(input.delivery_fee_per_km, DELIVERY_LIMITS.perKmMax)
    const intercityFee = intInRange(input.intercity_delivery_fee, DELIVERY_LIMITS.intercityFeeMax)
    if (base === 'invalid') return { error: `Prix de départ invalide (0 – ${formatNumber(DELIVERY_LIMITS.baseFeeMax)} FCFA)` }
    if (perKm === 'invalid') return { error: `Prix au km invalide (0 – ${formatNumber(DELIVERY_LIMITS.perKmMax)} FCFA)` }
    if (intercityFee === 'invalid') return { error: `Prix hors ville invalide (0 – ${formatNumber(DELIVERY_LIMITS.intercityFeeMax)} FCFA)` }

    if (option === 'per_km' && (base === null || perKm === null)) {
        return { error: 'Indiquez le prix de départ et le prix au km.' }
    }

    const delivers = option !== 'none' && !!input.delivers_intercity
    if (delivers && intercityFee === null) {
        return { error: 'Indiquez le prix de livraison vers les autres villes.' }
    }

    const update = {
        delivery_option: option,
        delivery_base_fee: option === 'per_km' ? base : null,
        delivery_fee_per_km: option === 'per_km' ? perKm : null,
        delivers_intercity: delivers,
        intercity_delivery_fee: delivers ? intercityFee : null,
        // Ancienne colonne encore lue par le checkout actuel : on la garde cohérente
        vendor_delivery_fee: legacyVendorDeliveryFee(option, option === 'per_km' ? base : null),
    }

    const { error } = await svc().from('profiles').update(update).eq('id', auth.userId)
    if (error?.code === '42703' || error?.code === 'PGRST204') return { error: MISSING_COLUMNS_MESSAGE }
    if (error) return { error: "L'enregistrement a échoué. Réessayez." }
    return { success: true }
}

/** Enregistre la position de la boutique (point de départ du calcul de distance). */
export async function saveVendorShopLocation(input: {
    latitude: number
    longitude: number
}): Promise<{ success: true } | { error: string }> {
    const auth = await requireVendor()
    if ('error' in auth) return { error: auth.error }

    const { latitude, longitude } = input
    if (
        typeof latitude !== 'number' || typeof longitude !== 'number' ||
        !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 || Math.abs(longitude) > 180
    ) {
        return { error: 'Position invalide.' }
    }

    const { error } = await svc().from('profiles').update({ latitude, longitude }).eq('id', auth.userId)
    if (error) return { error: "La position n'a pas pu être enregistrée. Réessayez." }
    return { success: true }
}

/**
 * Devis de livraison du panier (affichage au checkout).
 * Même calcul que celui refait à la création de la commande.
 */
export async function quoteCartDelivery(input: {
    sellerIds: string[]
    city: string | null
    latitude?: number | null
    longitude?: number | null
}): Promise<CartDeliveryQuote | { error: string }> {
    const ids = Array.isArray(input.sellerIds) ? input.sellerIds.filter(id => typeof id === 'string').slice(0, 30) : []
    return computeCartDelivery(svc(), ids, {
        city: typeof input.city === 'string' ? input.city : null,
        latitude: typeof input.latitude === 'number' ? input.latitude : null,
        longitude: typeof input.longitude === 'number' ? input.longitude : null,
    })
}
