/**
 * Configuration centralisée des fonctionnalités de Mayombe Market.
 * Modifier ici pour activer / désactiver un module sans toucher au code métier.
 *
 * RÈGLE : false = désactivé mais conservé dans le code, données intactes.
 */
export const FEATURES = {
    // ── Modules spécialisés (Mission 1) ──────────────────────────────────────
    restaurant: false,
    patisserie: false,
    hotel: false,
    immobilier: false,

    // ── Monétisation (Mission 7) ──────────────────────────────────────────────
    /** Commissions prélevées sur les ventes */
    commissions: false,
    /** Abonnements vendeurs (Starter / Pro / Premium) */
    subscriptions: false,
    /** Campagnes publicitaires payantes vendeurs */
    adCampaigns: true,   // conservées — paiement MTN auto déjà opérationnel
    /**
     * Publicités OFFERTES (lancement) : pas de paiement, l'admin valide toujours.
     * Limite : 1 pub offerte en cours par vendeur, 7 jours max. Mettre false pour revenir au payant.
     */
    freeAds: true,

    // ── Paiement (Mission 3) ──────────────────────────────────────────────────
    /** Paiement direct au vendeur (sinon : paiement à Mayombe Market) */
    directVendorPayment: true, // tunnel paiement direct vendeur (migration appliquée en prod)

    // ── Paiement à la livraison (COD) ─────────────────────────────────────────
    /** Activer le paiement à la livraison (cash on delivery) */
    cashOnDelivery: true,

    // ── Checkout invité ────────────────────────────────────────────────────────
    /** Commander sans compte (migration supabase-migration-guest-checkout.sql requise) */
    guestCheckout: true,

    // ── Google Sign-In ─────────────────────────────────────────────────────────
    /** Connexion / inscription via Google OAuth (config Supabase Dashboard requise) */
    googleSignIn: false,

    // ── Produits en brouillon ──────────────────────────────────────────────────
    /**
     * Autoriser les vendeurs non vérifiés à sauvegarder des brouillons.
     * Nécessite la migration supabase-migration-product-drafts.sql (is_draft column).
     */
    draftProducts: false,
} as const

export type FeatureFlag = keyof typeof FEATURES

export function isEnabled(flag: FeatureFlag): boolean {
    return FEATURES[flag]
}

/** Types de vendeur liés à un module spécialisé (désactivable ci-dessus). */
const SPECIALIZED_VENDOR_TYPES = ['restaurant', 'patisserie', 'hotel', 'immobilier'] as const
type SpecializedVendorType = typeof SPECIALIZED_VENDOR_TYPES[number]

function isSpecialized(v: string): v is SpecializedVendorType {
    return (SPECIALIZED_VENDOR_TYPES as readonly string[]).includes(v)
}

/**
 * Type de vendeur réellement utilisé par le site : un ancien compte « pâtisserie »,
 * « restaurant », etc. est traité comme un vendeur normal (marketplace) tant que son
 * module est désactivé. La valeur enregistrée en base n'est pas modifiée.
 */
export function effectiveVendorType(vendorType: string | null | undefined): string | null {
    if (!vendorType) return vendorType ?? null
    return isSpecialized(vendorType) && !FEATURES[vendorType] ? 'marketplace' : vendorType
}

/** Pages vendeur (catégories autorisées) sans les modules désactivés. */
export function effectiveVendorPages(pages: string[] | null | undefined): string[] | null {
    if (!Array.isArray(pages)) return pages ?? null
    const kept = pages.filter(p => !isSpecialized(p) || FEATURES[p])
    return kept.length ? kept : ['marketplace']
}
