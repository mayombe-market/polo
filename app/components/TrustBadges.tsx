'use client'

import { useEffect, useState } from 'react'
import { Handshake, Medal, ShieldCheck, ShoppingBag, Star, type LucideIcon } from 'lucide-react'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import {
    EMPTY_TRUST_STATS,
    MEET_MODE_LABEL,
    normalizeTrustStats,
    publicTrustBadges,
    trustBadgeDef,
    type TrustBadgeId,
    type TrustStats,
} from '@/lib/trustBadges'

export const TRUST_BADGE_ICONS: Record<TrustBadgeId, LucideIcon> = {
    verified: ShieldCheck,
    met: Handshake,
    sales_5: ShoppingBag,
    sales_21: Medal,
    excellence: Star,
}

/** Statistiques de confiance publiques d'un vendeur (ventes réussies, avis, rencontre). */
export function useTrustStats(sellerId: string | null | undefined) {
    const [stats, setStats] = useState<TrustStats>(EMPTY_TRUST_STATS)
    const [loaded, setLoaded] = useState(false)
    useEffect(() => {
        if (!sellerId) return
        let cancelled = false
        getSupabaseBrowserClient()
            .rpc('get_vendor_trust_stats', { p_seller_ids: [sellerId] })
            .then(({ data }) => {
                if (cancelled) return
                const row = Array.isArray(data) ? data[0] : null
                setStats(normalizeTrustStats(row))
                setLoaded(true)
            }, () => { if (!cancelled) setLoaded(true) })
        return () => { cancelled = true }
    }, [sellerId])
    return { stats, loaded }
}

type Props = {
    verified: boolean
    stats: TrustStats
    /** full : pastilles avec texte (boutique) · compact : icônes discrètes (fiche produit). */
    variant?: 'full' | 'compact'
    className?: string
}

/** Badges Mayombe Confiance ; toucher un badge affiche ce qu'il signifie. */
export default function TrustBadges({ verified, stats, variant = 'full', className = '' }: Props) {
    const ids = publicTrustBadges({ verified, stats })
    const [open, setOpen] = useState<TrustBadgeId | null>(null)
    if (ids.length === 0) return null

    const meaning = (id: TrustBadgeId) => {
        const def = trustBadgeDef(id)
        if (id === 'met' && stats.met_method) return `${def.meaning.split(',')[0]} (${MEET_MODE_LABEL[stats.met_method]}) et a vu son activité.`
        if (id === 'sales_5' || id === 'sales_21') return `${def.meaning} (${stats.completed_sales} à ce jour)`
        if (id === 'excellence') return `${def.meaning} Note actuelle : ${stats.average_rating.toFixed(1)}/5 sur ${stats.review_count} avis.`
        return def.meaning
    }

    if (variant === 'compact') {
        return (
            <div className={`flex flex-wrap items-center gap-1 ${className}`}>
                {ids.map(id => {
                    const Icon = TRUST_BADGE_ICONS[id]
                    const def = trustBadgeDef(id)
                    return (
                        <span
                            key={id}
                            title={`${def.label} — ${meaning(id)}`}
                            aria-label={def.label}
                            className={`inline-flex h-6 items-center gap-1 rounded-full border px-1.5 text-[10px] font-bold ${def.tone}`}
                        >
                            <Icon size={12} aria-hidden />
                            <span className="hidden sm:inline">{def.label}</span>
                        </span>
                    )
                })}
            </div>
        )
    }

    return (
        <div className={className}>
            <div className="flex flex-wrap justify-center gap-2">
                {ids.map(id => {
                    const Icon = TRUST_BADGE_ICONS[id]
                    const def = trustBadgeDef(id)
                    const isOpen = open === id
                    return (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setOpen(isOpen ? null : id)}
                            aria-expanded={isOpen}
                            title={meaning(id)}
                            className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors duration-200 ${def.tone} ${isOpen ? 'ring-2 ring-offset-1 ring-current/30' : ''}`}
                        >
                            <Icon size={14} aria-hidden />
                            {def.label}
                        </button>
                    )
                })}
            </div>
            {open && (
                <p role="status" className="mx-auto mt-2 max-w-sm rounded-2xl bg-slate-50 px-4 py-2.5 text-center text-xs leading-relaxed text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    <span className="font-bold">{trustBadgeDef(open).label} : </span>
                    {meaning(open)}
                    <span className="mt-1 block text-[10px] text-slate-400">Badge gratuit, attribué par Mayombe Market : il ne s’achète pas.</span>
                </p>
            )}
        </div>
    )
}
