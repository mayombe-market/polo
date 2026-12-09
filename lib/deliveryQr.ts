/**
 * QR code de livraison : le client le montre à la remise du colis, le vendeur (ou son livreur
 * connecté au compte vendeur) le scanne avec l'appareil photo du téléphone.
 * Le lien ouvre /livraison/<commande>?c=<code> ; la validation passe par confirmDeliveryWithCode,
 * qui consomme le code (RPC consume_delivery_code) : une fois utilisé, le QR ne marche plus.
 */
const SITE = 'https://www.mayombe-market.com'

export function deliveryQrPath(orderId: string, code: string): string {
    return `/livraison/${encodeURIComponent(orderId)}?c=${encodeURIComponent(code)}`
}

export function deliveryQrUrl(orderId: string, code: string): string {
    return `${SITE}${deliveryQrPath(orderId, code)}`
}
