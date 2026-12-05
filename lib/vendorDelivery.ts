import { formatNumber } from '@/lib/formatNumber'
/**
 * Livraison gérée par le vendeur — source de vérité unique (client + serveur).
 * Fichier pur : aucun import serveur, utilisable dans les composants et les actions.
 */

export type VendorDeliveryOption = 'free' | 'per_km' | 'none'

export interface VendorDeliverySettings {
    delivery_option: VendorDeliveryOption | null
    delivery_base_fee: number | null
    delivery_fee_per_km: number | null
    delivers_intercity: boolean
    intercity_delivery_fee: number | null
    /** Ville de la boutique (profiles.city) */
    city: string | null
    /** Position de la boutique (profiles.latitude / longitude) */
    latitude: number | null
    longitude: number | null
}

export interface BuyerLocation {
    city: string | null
    latitude?: number | null
    longitude?: number | null
}

export type VendorDeliveryQuote =
    /** Livraison possible, prix connu (0 = gratuite) */
    | { kind: 'fee'; fee: number; km: number | null; intercity: boolean }
    /** Livraison possible, prix fixé par téléphone avec le vendeur */
    | { kind: 'to_agree'; reason: 'no_buyer_gps' | 'no_shop_gps' | 'not_configured' }
    /** Le vendeur ne livre pas : retrait chez lui seulement */
    | { kind: 'pickup_only'; reason: 'vendor_no_delivery' | 'other_city' }

export const DELIVERY_LIMITS = {
    baseFeeMax: 50_000,
    perKmMax: 10_000,
    intercityFeeMax: 100_000,
} as const

/** Valeurs proposées par défaut au vendeur qui choisit « base + prix au km ». */
export const DELIVERY_DEFAULTS = {
    baseFee: 500,
    perKm: 200,
} as const

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371
    const toRad = (d: number) => (d * Math.PI) / 180
    const dLat = toRad(lat2 - lat1)
    const dLng = toRad(lng2 - lng1)
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
    return 2 * R * Math.asin(Math.sqrt(a))
}

function isCoord(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v)
}

/** « Pointe-Noire », « pointe-noire », « pointe noire » → « pointenoire » */
export function normalizeCity(city: string | null | undefined): string {
    return (city || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z]/g, '')
}

export function isSameCity(a: string | null | undefined, b: string | null | undefined): boolean {
    const na = normalizeCity(a)
    const nb = normalizeCity(b)
    // Ville inconnue d'un côté : on ne bloque pas la livraison
    if (!na || !nb) return true
    return na === nb
}

/** Prix pour une distance : base + prix au km × km arrondis au supérieur (minimum 1 km). */
export function perKmFee(baseFee: number, perKm: number, km: number): number {
    const billableKm = Math.max(1, Math.ceil(km))
    return Math.max(0, Math.round(baseFee + perKm * billableKm))
}

/** Devis de livraison d'UN vendeur pour un acheteur. */
export function quoteVendorDelivery(settings: VendorDeliverySettings, buyer: BuyerLocation): VendorDeliveryQuote {
    const option = settings.delivery_option

    if (option === 'none') return { kind: 'pickup_only', reason: 'vendor_no_delivery' }

    if (!isSameCity(settings.city, buyer.city)) {
        if (settings.delivers_intercity && settings.intercity_delivery_fee != null) {
            return { kind: 'fee', fee: settings.intercity_delivery_fee, km: null, intercity: true }
        }
        return { kind: 'pickup_only', reason: 'other_city' }
    }

    if (option === 'free') return { kind: 'fee', fee: 0, km: null, intercity: false }

    if (option !== 'per_km') return { kind: 'to_agree', reason: 'not_configured' }

    if (!isCoord(settings.latitude) || !isCoord(settings.longitude)) {
        return { kind: 'to_agree', reason: 'no_shop_gps' }
    }
    if (!isCoord(buyer.latitude) || !isCoord(buyer.longitude)) {
        return { kind: 'to_agree', reason: 'no_buyer_gps' }
    }

    const km = haversineKm(settings.latitude, settings.longitude, buyer.latitude, buyer.longitude)
    const fee = perKmFee(settings.delivery_base_fee ?? 0, settings.delivery_fee_per_km ?? 0, km)
    return { kind: 'fee', fee, km: Math.round(km * 10) / 10, intercity: false }
}

/**
 * Valeur de l'ancienne colonne `vendor_delivery_fee`, gardée en phase avec les nouveaux réglages
 * tant que le checkout ne lit pas encore ces derniers.
 */
export function legacyVendorDeliveryFee(
    option: VendorDeliveryOption | null,
    baseFee: number | null,
): number | null {
    if (option === 'free') return 0
    if (option === 'per_km') return baseFee ?? 0
    return null
}

/** Libellé d'un mode de livraison (y compris les anciens modes des commandes passées). */
export function deliveryModeLabel(mode: string | null | undefined, toAgree = false): string {
    switch (mode) {
        case 'vendor_delivery': return toAgree ? 'Livraison par le vendeur (frais à convenir)' : 'Livraison par le vendeur'
        case 'pickup': return 'Retrait chez le vendeur'
        case 'reserve_pickup': return 'Réservation, retrait chez le vendeur'
        // Anciens modes (commandes passées avant la livraison par le vendeur)
        case 'express': return 'Livraison express'
        case 'standard': return 'Livraison standard'
        case 'inter_urban': return 'Livraison inter-ville'
        default: return 'Livraison'
    }
}

interface BreakdownLine { seller_id?: string; fee?: number | null; km?: number | null; to_agree?: boolean; intercity?: boolean }

/**
 * Résumé court de la livraison d'une commande, pour un vendeur donné (ou toute la commande).
 * Ex. : « Livraison par le vendeur · 1 500 F · 4,2 km », « Livraison par le vendeur · frais à convenir ».
 */
export function orderDeliverySummary(
    order: { delivery_mode?: string | null; delivery_fee?: number | null; delivery_fee_to_agree?: boolean | null; delivery_breakdown?: unknown },
    sellerId?: string,
): string {
    const mode = order.delivery_mode
    const label = deliveryModeLabel(mode)
    if (mode !== 'vendor_delivery') {
        return order.delivery_fee && order.delivery_fee > 0 ? `${label} · ${formatNumber(order.delivery_fee)} F` : label
    }
    const lines = Array.isArray(order.delivery_breakdown) ? (order.delivery_breakdown as BreakdownLine[]) : []
    const line = sellerId ? lines.find(l => l?.seller_id === sellerId) : undefined
    if (line) {
        if (line.to_agree) return `${label} · frais à convenir`
        const fee = line.fee ?? 0
        const parts = [label, fee > 0 ? `${formatNumber(fee)} F` : 'gratuite']
        if (line.km != null) parts.push(`${formatNumber(line.km)} km`)
        if (line.intercity) parts.push('autre ville')
        return parts.join(' · ')
    }
    const fee = order.delivery_fee ?? 0
    if (order.delivery_fee_to_agree) return fee > 0 ? `${label} · ${formatNumber(fee)} F + à convenir` : `${label} · frais à convenir`
    return `${label} · ${fee > 0 ? `${formatNumber(fee)} F` : 'gratuite'}`
}
