/**
 * Confiance acheteur : numéro WhatsApp Mayombe, message de commande pré-rempli,
 * et textes de la garantie « produit pas conforme = vous ne payez rien ».
 * Source unique : importée par la fiche produit, le checkout et /acheter-en-confiance.
 */

export const MAYOMBE_WHATSAPP_NUMBER = '242064488244'
export const MAYOMBE_WHATSAPP_LABEL = '06 448 82 44'
export const MAYOMBE_PHONE_LABEL = '06 495 62 79'
export const MAYOMBE_PHONE_TEL = '+242064956279'

export const GUARANTEE_TITLE = 'Garantie Mayombe'
export const GUARANTEE_TEXT =
    "Produit pas comme sur la photo ? Vous le refusez devant le livreur : avec le paiement à la livraison, vous ne payez rien, même pas la livraison."

export type WhatsAppOrderItem = {
    name: string
    price: number
    quantity?: number
    size?: string | null
    color?: string | null
    shop?: string | null
}

const fcfa = (n: number) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR')} FCFA`

/** Lien wa.me vers Mayombe avec la commande déjà écrite (le client n'a plus qu'à envoyer). */
export function buildWhatsAppOrderLink(items: WhatsAppOrderItem[], pageUrl?: string): string {
    const lines = items.slice(0, 10).map(it => {
        const qty = it.quantity && it.quantity > 1 ? `${it.quantity} × ` : ''
        const opts = [it.size && `taille ${it.size}`, it.color && `couleur ${it.color}`].filter(Boolean).join(', ')
        const shop = it.shop ? ` (Boutique ${it.shop})` : ''
        return `• ${qty}${String(it.name).trim()}${opts ? ` — ${opts}` : ''} à ${fcfa(it.price)}${shop}`
    })
    const text = [
        'Bonjour Mayombe Market, je veux commander :',
        ...lines,
        ...(pageUrl ? [pageUrl] : []),
        'Je suis à (ville, quartier) : ',
    ].join('\n')
    return `https://wa.me/${MAYOMBE_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`
}
