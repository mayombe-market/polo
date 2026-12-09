/**
 * Mayombe Confiance — source unique des badges vendeurs.
 *
 * Les badges sont GRATUITS : ils ne s'achètent pas, ils se méritent.
 * - Identité vérifiée      : vérification existante (profiles.verification_status = 'verified')
 * - Rencontré par Mayombe  : attribué par l'admin après une rencontre en personne ou un appel vidéo.
 *                            Demande possible à partir de 10 ventes réussies ET 1 mois d'ancienneté.
 * - 5 ventes réussies      : automatique
 * - Vendeur expérimenté    : automatique (plus de 20 ventes, soit 21 et +)
 * - Excellence client      : automatique (au moins 10 avis, note moyenne ≥ 4,5/5)
 *
 * Vente réussie = commande au statut « delivered » (code de livraison saisi par le vendeur),
 * calculée en base par get_vendor_trust_stats (annulation ⇒ la vente ne compte plus).
 * Les badges automatiques sont recalculés à chaque affichage : ils disparaissent si les
 * conditions ne sont plus remplies.
 */

/** Seuils réglables (une seule source de vérité). */
export const TRUST_THRESHOLDS = {
    salesFirst: 5,
    salesExperienced: 21,
    excellenceMinReviews: 10,
    excellenceMinRating: 4.5,
    /** Rencontre : demande possible à partir de ce nombre de ventes réussies… */
    meetMinSales: 10,
    /** … et de cette ancienneté du compte (jours). */
    meetMinDays: 30,
} as const

export type TrustBadgeId = 'verified' | 'met' | 'sales_5' | 'sales_21' | 'excellence'

export type TrustStats = {
    completed_sales: number
    review_count: number
    average_rating: number
    met_badge: boolean
    met_method: 'in_person' | 'video' | null
}

export const EMPTY_TRUST_STATS: TrustStats = {
    completed_sales: 0,
    review_count: 0,
    average_rating: 0,
    met_badge: false,
    met_method: null,
}

export type TrustBadgeDef = {
    id: TrustBadgeId
    label: string
    /** Explication pour l'acheteur (survol / clic). */
    meaning: string
    /** Comment l'obtenir (espace vendeur). */
    howTo: string
    automatic: boolean
    /** Classes Tailwind : pastille. */
    tone: string
}

export const TRUST_BADGES: TrustBadgeDef[] = [
    {
        id: 'verified',
        label: 'Identité vérifiée',
        meaning: 'Mayombe Market a contrôlé la pièce d’identité de ce vendeur.',
        howTo: 'Envoyez votre pièce d’identité depuis « Vérification » : l’équipe la contrôle.',
        automatic: false,
        tone: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
    },
    {
        id: 'met',
        label: 'Rencontré par Mayombe',
        meaning: 'L’équipe Mayombe a rencontré ce vendeur, en personne ou en appel vidéo, et a vu son activité.',
        howTo: `Après ${TRUST_THRESHOLDS.meetMinSales} ventes réussies et 1 mois sur Mayombe Market, demandez une rencontre (en personne ou en appel vidéo) : l’équipe vous contacte pour fixer un rendez-vous.`,
        automatic: false,
        tone: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30',
    },
    {
        id: 'sales_5',
        label: '5 ventes réussies',
        meaning: `Au moins ${TRUST_THRESHOLDS.salesFirst} commandes livrées à des clients sur Mayombe Market.`,
        howTo: `Livrez ${TRUST_THRESHOLDS.salesFirst} commandes : à chaque remise, tapez le code de livraison du client.`,
        automatic: true,
        tone: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:border-orange-500/30',
    },
    {
        id: 'sales_21',
        label: 'Vendeur expérimenté',
        meaning: `Plus de 20 commandes livrées à des clients sur Mayombe Market.`,
        howTo: `Livrez ${TRUST_THRESHOLDS.salesExperienced} commandes avec le code de livraison du client.`,
        automatic: true,
        tone: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:border-violet-500/30',
    },
    {
        id: 'excellence',
        label: 'Excellence client',
        meaning: `Au moins ${TRUST_THRESHOLDS.excellenceMinReviews} avis de clients livrés, avec une note moyenne d’au moins 4,5/5.`,
        howTo: `Obtenez ${TRUST_THRESHOLDS.excellenceMinReviews} avis clients et gardez une moyenne d’au moins 4,5/5.`,
        automatic: true,
        tone: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
    },
]

export const trustBadgeDef = (id: TrustBadgeId) => TRUST_BADGES.find(b => b.id === id)!

export function normalizeTrustStats(raw: Partial<Record<keyof TrustStats, unknown>> | null | undefined): TrustStats {
    if (!raw) return EMPTY_TRUST_STATS
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
    const method = raw.met_method === 'in_person' || raw.met_method === 'video' ? raw.met_method : null
    return {
        completed_sales: Math.max(0, Math.floor(n(raw.completed_sales))),
        review_count: Math.max(0, Math.floor(n(raw.review_count))),
        average_rating: Math.round(n(raw.average_rating) * 10) / 10,
        met_badge: raw.met_badge === true,
        met_method: method,
    }
}

/** Tous les badges obtenus (cumulables). */
export function earnedTrustBadges(input: { verified: boolean; stats: TrustStats }): TrustBadgeId[] {
    const { verified, stats } = input
    const t = TRUST_THRESHOLDS
    const out: TrustBadgeId[] = []
    if (verified) out.push('verified')
    if (stats.met_badge) out.push('met')
    if (stats.completed_sales >= t.salesFirst) out.push('sales_5')
    if (stats.completed_sales >= t.salesExperienced) out.push('sales_21')
    if (stats.review_count >= t.excellenceMinReviews && stats.average_rating >= t.excellenceMinRating) out.push('excellence')
    return out
}

/**
 * Badges affichés publiquement : « Vendeur expérimenté » remplace « 5 ventes réussies »
 * (même échelle) pour ne pas encombrer la boutique.
 */
export function publicTrustBadges(input: { verified: boolean; stats: TrustStats }): TrustBadgeId[] {
    const earned = earnedTrustBadges(input)
    return earned.includes('sales_21') ? earned.filter(id => id !== 'sales_5') : earned
}

/** Progression vers un seuil de ventes (0 → 1) et nombre restant. */
export function salesProgress(sales: number, target: number) {
    const remaining = Math.max(0, target - sales)
    return { remaining, ratio: Math.min(1, target > 0 ? sales / target : 1), done: remaining === 0 }
}

export const MEET_MODE_LABEL: Record<'in_person' | 'video', string> = {
    in_person: 'en personne',
    video: 'en appel vidéo',
}

const DAY_MS = 86_400_000

export type MeetEligibility = {
    eligible: boolean
    salesRemaining: number
    daysRemaining: number
}

/** Le vendeur peut-il demander une rencontre ? (10 ventes réussies ET 1 mois d'ancienneté) */
export function meetEligibility(input: { completedSales: number; accountCreatedAt: string | null | undefined; now?: number }): MeetEligibility {
    const t = TRUST_THRESHOLDS
    const now = input.now ?? Date.now()
    const created = input.accountCreatedAt ? Date.parse(input.accountCreatedAt) : NaN
    const ageDays = Number.isFinite(created) ? Math.floor((now - created) / DAY_MS) : 0
    const salesRemaining = Math.max(0, t.meetMinSales - input.completedSales)
    const daysRemaining = Math.max(0, t.meetMinDays - ageDays)
    return { eligible: salesRemaining === 0 && daysRemaining === 0, salesRemaining, daysRemaining }
}

/** Pourquoi les badges comptent (section « Mes objectifs » + guide). */
export const TRUST_WHY = [
    'Les clients achètent plus facilement à un vendeur qui a des badges : ils savent qu’il est sérieux.',
    'Vos badges s’affichent sur votre boutique et sur chacun de vos produits.',
    'Ils sont gratuits : ils ne s’achètent pas, ils se méritent.',
]

/** Conseils concrets pour avancer vers les badges. */
export const TRUST_TIPS = [
    { title: 'Publiez plus de produits', text: 'Plus vous avez de produits en ligne, avec de belles photos et un prix clair, plus vous êtes vu.' },
    { title: 'Partagez votre boutique', text: 'Envoyez le lien de votre boutique à votre entourage, sur WhatsApp (statut, groupes), Facebook, TikTok et Instagram.' },
    { title: 'Répondez vite', text: 'Un client qui attend achète ailleurs : gardez votre téléphone à portée de main.' },
    { title: 'Tapez le code de livraison', text: 'À chaque remise, demandez au client son code et tapez-le : sans code, la vente ne compte pas.' },
    { title: 'Demandez un avis', text: 'Après la livraison, invitez le client à noter votre boutique : les avis font gagner « Excellence client ».' },
]
