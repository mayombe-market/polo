'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, Lightbulb, Target } from 'lucide-react'
import { getMyTrustOverview, type TrustOverview } from '@/app/actions/trust'
import { TRUST_BADGE_ICONS } from '@/app/components/TrustBadges'
import {
    TRUST_BADGES,
    TRUST_THRESHOLDS,
    TRUST_TIPS,
    TRUST_WHY,
    earnedTrustBadges,
    type TrustBadgeId,
} from '@/lib/trustBadges'

/**
 * « Mes objectifs » (accueil du tableau de bord vendeur) : badges obtenus, progression vers
 * chacun, pourquoi c'est important et conseils concrets pour vendre plus.
 */
export default function VendorGoals({ onOpenBadges }: { onOpenBadges?: () => void }) {
    const [data, setData] = useState<TrustOverview | null>(null)

    useEffect(() => {
        let cancelled = false
        getMyTrustOverview().then(res => { if (!cancelled && !('error' in res)) setData(res) }, () => {})
        return () => { cancelled = true }
    }, [])

    if (!data) return null
    return <VendorGoalsView data={data} onOpenBadges={onOpenBadges} />
}

export function VendorGoalsView({ data, onOpenBadges }: { data: TrustOverview; onOpenBadges?: () => void }) {
    const [showTips, setShowTips] = useState(false)
    const { stats, verified, meet } = data
    const earned = new Set(earnedTrustBadges({ verified, stats }))
    const t = TRUST_THRESHOLDS
    const pl = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`

    const goal = (id: TrustBadgeId): { ratio: number; text: string } => {
        switch (id) {
            case 'verified':
                return { ratio: data.verificationStatus === 'pending' ? 0.5 : 0, text: data.verificationStatus === 'pending' ? 'Vos pièces sont en cours de contrôle.' : 'Envoyez votre pièce d’identité (menu « Vérification »).' }
            case 'sales_5':
                return { ratio: Math.min(1, stats.completed_sales / t.salesFirst), text: `${stats.completed_sales}/${t.salesFirst} ventes` }
            case 'met':
                return meet.eligible
                    ? { ratio: 1, text: 'Vous pouvez demander la rencontre !' }
                    : { ratio: Math.min(1, stats.completed_sales / t.meetMinSales), text: `${Math.min(stats.completed_sales, t.meetMinSales)}/${t.meetMinSales} ventes${meet.daysRemaining > 0 ? ` · encore ${pl(meet.daysRemaining, 'jour')}` : ''}` }
            case 'sales_21':
                return { ratio: Math.min(1, stats.completed_sales / t.salesExperienced), text: `${stats.completed_sales}/${t.salesExperienced} ventes` }
            case 'excellence':
                return stats.review_count < t.excellenceMinReviews
                    ? { ratio: stats.review_count / t.excellenceMinReviews, text: `${stats.review_count}/${t.excellenceMinReviews} avis clients` }
                    : { ratio: 0.9, text: `Note ${stats.average_rating.toFixed(1)}/5 : il faut 4,5/5` }
        }
    }

    return (
        <section aria-labelledby="goals-title" className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 md:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="goals-title" className="flex items-center gap-2 text-sm font-black uppercase tracking-wide dark:text-white">
                    <Target size={18} className="text-orange-500" aria-hidden /> Mes objectifs
                </h2>
                <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-black text-orange-700 dark:bg-orange-500/10 dark:text-orange-300">
                    {earned.size}/{TRUST_BADGES.length} badges
                </span>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-white">Les badges vous font vendre plus.</strong> {TRUST_WHY[0]} {TRUST_WHY[1]}
            </p>

            <ul className="mt-4 space-y-3">
                {TRUST_BADGES.map(def => {
                    const Icon = TRUST_BADGE_ICONS[def.id]
                    const has = earned.has(def.id)
                    const g = has ? null : goal(def.id)
                    return (
                        <li key={def.id} className="flex items-center gap-3">
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${has ? def.tone : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-800'}`}>
                                <Icon size={16} aria-hidden />
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="min-w-0 text-sm font-bold leading-tight dark:text-white">{def.label}</p>
                                    {has
                                        ? <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-black text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={13} /> Obtenu</span>
                                        : <span className="shrink-0 text-[11px] font-semibold text-slate-500">{g?.text}</span>}
                                </div>
                                {!has && g && (
                                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
                                        <div className="h-full rounded-full bg-orange-500" style={{ width: `${Math.round(g.ratio * 100)}%` }} />
                                    </div>
                                )}
                            </div>
                        </li>
                    )
                })}
            </ul>

            <button type="button" onClick={() => setShowTips(v => !v)} aria-expanded={showTips}
                className="mt-5 flex min-h-11 w-full cursor-pointer items-center justify-between rounded-2xl bg-amber-50 px-4 text-left text-sm font-bold text-amber-900 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-200">
                <span className="flex items-center gap-2"><Lightbulb size={16} aria-hidden /> Comment avoir plus de ventes et de badges ?</span>
                <ChevronDown size={16} className={`transition-transform duration-200 ${showTips ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {showTips && (
                <ol className="mt-3 space-y-2.5">
                    {TRUST_TIPS.map((tip, i) => (
                        <li key={tip.title} className="flex gap-3 text-sm">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-500 text-xs font-black text-white">{i + 1}</span>
                            <p className="leading-relaxed text-slate-600 dark:text-slate-300"><strong className="text-slate-900 dark:text-white">{tip.title} :</strong> {tip.text}</p>
                        </li>
                    ))}
                </ol>
            )}

            {onOpenBadges && (
                <button type="button" onClick={onOpenBadges}
                    className="mt-4 inline-flex min-h-11 cursor-pointer items-center gap-1 text-xs font-black uppercase text-orange-600 hover:underline">
                    Voir le détail de mes badges <ChevronRight size={14} aria-hidden />
                </button>
            )}
        </section>
    )
}
