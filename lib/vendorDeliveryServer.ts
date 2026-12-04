import 'server-only'
import {
    quoteVendorDelivery,
    type BuyerLocation,
    type VendorDeliveryOption,
    type VendorDeliveryQuote,
    type VendorDeliverySettings,
} from '@/lib/vendorDelivery'

/** Client Supabase minimal (serveur) : volontairement lâche pour éviter TS2589. */
type AnyClient = { from: (table: string) => any }

export interface SellerDeliveryLine {
    seller_id: string
    shop_name: string | null
    pickup_address: string | null
    quote: VendorDeliveryQuote
}

export interface CartDeliveryQuote {
    lines: SellerDeliveryLine[]
    /** Tous les vendeurs peuvent livrer (prix connu ou à convenir) */
    canDeliver: boolean
    /** Somme des frais connus */
    deliveryFee: number
    /** Au moins un vendeur fixera son prix par téléphone */
    feeToAgree: boolean
}

const SELECT =
    'id, shop_name, store_name, full_name, city, latitude, longitude, vendor_delivery_fee, vendor_pickup_address, delivery_option, delivery_base_fee, delivery_fee_per_km, delivers_intercity, intercity_delivery_fee'

function toSettings(row: any): VendorDeliverySettings {
    const option: VendorDeliveryOption | null =
        row.delivery_option === 'free' || row.delivery_option === 'per_km' || row.delivery_option === 'none'
            ? row.delivery_option
            : null
    return {
        delivery_option: option,
        delivery_base_fee: row.delivery_base_fee ?? null,
        delivery_fee_per_km: row.delivery_fee_per_km ?? null,
        delivers_intercity: !!row.delivers_intercity,
        intercity_delivery_fee: row.intercity_delivery_fee ?? null,
        city: row.city ?? null,
        latitude: typeof row.latitude === 'number' ? row.latitude : null,
        longitude: typeof row.longitude === 'number' ? row.longitude : null,
    }
}

function quoteRow(row: any, buyer: BuyerLocation): VendorDeliveryQuote {
    const settings = toSettings(row)
    // Vendeur pas encore passé aux nouveaux réglages mais qui avait un prix fixe : on le respecte
    if (settings.delivery_option === null && typeof row.vendor_delivery_fee === 'number') {
        const q = quoteVendorDelivery({ ...settings, delivery_option: 'free' }, buyer)
        return q.kind === 'fee' && !q.intercity ? { ...q, fee: row.vendor_delivery_fee } : q
    }
    return quoteVendorDelivery(settings, buyer)
}

export async function computeCartDelivery(
    client: AnyClient,
    sellerIds: string[],
    buyer: BuyerLocation,
): Promise<CartDeliveryQuote | { error: string }> {
    const ids = [...new Set(sellerIds.filter(Boolean))]
    if (ids.length === 0) return { lines: [], canDeliver: false, deliveryFee: 0, feeToAgree: false }

    const { data, error } = await client.from('profiles').select(SELECT).in('id', ids)
    if (error) return { error: 'Impossible de calculer la livraison. Réessayez.' }

    const rows: any[] = data || []
    const lines: SellerDeliveryLine[] = ids.map(id => {
        const row = rows.find(r => r.id === id) || { id }
        return {
            seller_id: id,
            shop_name: row.shop_name || row.store_name || row.full_name || null,
            pickup_address: row.vendor_pickup_address || null,
            quote: quoteRow(row, buyer),
        }
    })

    const canDeliver = lines.every(l => l.quote.kind !== 'pickup_only')
    const deliveryFee = lines.reduce((s, l) => s + (l.quote.kind === 'fee' ? l.quote.fee : 0), 0)
    const feeToAgree = lines.some(l => l.quote.kind === 'to_agree')
    return { lines, canDeliver, deliveryFee, feeToAgree }
}

/** Détail stocké sur la commande (orders.delivery_breakdown). */
export function deliveryBreakdownForOrder(quote: CartDeliveryQuote) {
    return quote.lines.map(l => ({
        seller_id: l.seller_id,
        kind: l.quote.kind,
        fee: l.quote.kind === 'fee' ? l.quote.fee : null,
        km: l.quote.kind === 'fee' ? l.quote.km : null,
        intercity: l.quote.kind === 'fee' ? l.quote.intercity : false,
        to_agree: l.quote.kind === 'to_agree',
    }))
}

export type DeliveryValidation =
    | { mode: string; fee: number; breakdown: ReturnType<typeof deliveryBreakdownForOrder> | null; toAgree: boolean }
    | { error: string }

/**
 * Valide le mode et les frais envoyés par le client en les recalculant.
 * Modes acceptés : vendor_delivery (livraison par le(s) vendeur(s)), pickup / reserve_pickup (retrait).
 */
export async function validateOrderDelivery(
    client: AnyClient,
    sellerIds: string[],
    input: { mode: string | undefined; fee: number; city: string | null; latitude?: number | null; longitude?: number | null },
    allowReservePickup = false,
): Promise<DeliveryValidation> {
    const mode = (input.mode || '').trim()

    if (mode === 'pickup' || (allowReservePickup && mode === 'reserve_pickup')) {
        if (input.fee !== 0) return { error: 'Retrait chez le vendeur : aucun frais de livraison.' }
        return { mode, fee: 0, breakdown: null, toAgree: false }
    }

    if (mode !== 'vendor_delivery') {
        return { error: 'Ce mode de livraison n’existe plus. Rafraîchissez la page.' }
    }

    const quote = await computeCartDelivery(client, sellerIds, {
        city: input.city,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
    })
    if ('error' in quote) return quote
    if (!quote.canDeliver) {
        return { error: 'Un vendeur de votre panier ne livre pas à votre adresse : choisissez le retrait chez le vendeur.' }
    }
    if (input.fee !== quote.deliveryFee) {
        return { error: 'Les frais de livraison ont changé. Rafraîchissez la page.' }
    }
    return { mode, fee: quote.deliveryFee, breakdown: deliveryBreakdownForOrder(quote), toAgree: quote.feeToAgree }
}
