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
