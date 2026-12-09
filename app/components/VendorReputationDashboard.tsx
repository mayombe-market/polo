'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, ChevronRight, Clock, Loader2, MessageSquareReply, Star, Video, Users } from 'lucide-react'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import { cancelMeetingRequest, getMyTrustOverview, requestMeeting, type TrustOverview } from '@/app/actions/trust'
import {
    EMPTY_TRUST_STATS,
    MEET_MODE_LABEL,
    TRUST_BADGES,
    TRUST_THRESHOLDS,
    earnedTrustBadges,
    salesProgress,
    type TrustBadgeId,
} from '@/lib/trustBadges'
import { TRUST_BADGE_ICONS } from './TrustBadges'
import VendorReviewCard, { type VendorReview } from './VendorReviewCard'

const fmtDate = (d?: string | null) =>
    d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : ''

function ProgressBar({ ratio }: { ratio: number }) {
    return (
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
            <div className="h-full rounded-full bg-orange-500 transition-[width] duration-500" style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>
    )
}

/** Mayombe Confiance — badges, progression, avis et demande de rencontre (espace vendeur). */
export default function VendorReputationDashboard({
    profile,
    onNavigate,
}: {
    profile: { id?: string } | null
    followerCount?: number
    onNavigate?: (page: 'verification' | 'orders') => void
}) {
    const [overview, setOverview] = useState<TrustOverview | null>(null)
    const [reviews, setReviews] = useState<VendorReview[]>([])
    const [loading, setLoading] = useState(true)
    const [mode, setMode] = useState<'in_person' | 'video' | null>(null)
    const [note, setNote] = useState('')
    const [sending, setSending] = useState(false)

    const load = useCallback(async () => {
        if (!profile?.id) { setLoading(false); return }
        const [ov, rv] = await Promise.all([
            getMyTrustOverview().catch(() => null),
            getSupabaseBrowserClient().rpc('get_seller_reviews', { p_seller_id: profile.id }).then(r => r.data, () => null),
        ])
        if (ov && !('error' in ov)) setOverview(ov)
        setReviews(Array.isArray(rv) ? (rv as VendorReview[]) : [])
        setLoading(false)
    }, [profile?.id])

    useEffect(() => { void load() }, [load])

    const stats = overview?.stats ?? EMPTY_TRUST_STATS
    const verified = overview?.verified ?? false
    const earned = useMemo(() => new Set(earnedTrustBadges({ verified, stats })), [verified, stats])
    const unanswered = reviews.filter(r => !r.vendor_reply)
    const answered = reviews.filter(r => r.vendor_reply)
    const req = overview?.request ?? null
    const openReq = req && (req.status === 'pending' || req.status === 'scheduled') ? req : null
    const meet = overview?.meet ?? null

    const sendRequest = async () => {
        if (!mode) return
        setSending(true)
        const res = await requestMeeting({ mode, note })
        setSending(false)
        if ('error' in res) { toast.error(res.error); return }
        toast.success('Demande envoyée : l’équipe Mayombe vous contacte pour fixer le rendez-vous.')
        setMode(null); setNote('')
        void load()
    }

    const cancelRequest = async () => {
        if (!openReq) return
        setSending(true)
        const res = await cancelMeetingRequest(openReq.id)
        setSending(false)
        if ('error' in res) { toast.error(res.error); return }
        toast.success('Demande annulée')
        void load()
    }

    if (loading) {
        return (
            <div className="flex justify-center py-20">
                <Loader2 className="animate-spin text-orange-500" size={28} />
            </div>
        )
    }

    const s5 = salesProgress(stats.completed_sales, TRUST_THRESHOLDS.salesFirst)
    const s21 = salesProgress(stats.completed_sales, TRUST_THRESHOLDS.salesExperienced)
    const reviewsLeft = Math.max(0, TRUST_THRESHOLDS.excellenceMinReviews - stats.review_count)
    const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`

    const progressFor = (id: TrustBadgeId) => {
        if (id === 'sales_5' && !s5.done) return { ratio: s5.ratio, text: `${stats.completed_sales}/${TRUST_THRESHOLDS.salesFirst} — plus que ${plural(s5.remaining, 'vente')} réussie${s5.remaining > 1 ? 's' : ''}.` }
        if (id === 'sales_21' && !s21.done) return { ratio: s21.ratio, text: `${stats.completed_sales}/${TRUST_THRESHOLDS.salesExperienced} — plus que ${plural(s21.remaining, 'vente')} réussie${s21.remaining > 1 ? 's' : ''}.` }
        if (id === 'excellence' && !earned.has('excellence')) {
            const ratio = Math.min(1, stats.review_count / TRUST_THRESHOLDS.excellenceMinReviews)
            const text = reviewsLeft > 0
                ? `${stats.review_count}/${TRUST_THRESHOLDS.excellenceMinReviews} avis — encore ${reviewsLeft} avis${stats.review_count > 0 ? ` (note actuelle ${stats.average_rating.toFixed(1)}/5)` : ''}.`
                : `Note actuelle ${stats.average_rating.toFixed(1)}/5 : il faut au moins 4,5/5.`
            return { ratio, text }
        }
        if (id === 'met' && !earned.has('met') && meet && !meet.eligible) {
            const ratio = Math.min(1, stats.completed_sales / TRUST_THRESHOLDS.meetMinSales)
            const parts: string[] = []
            if (meet.salesRemaining > 0) parts.push(`encore ${plural(meet.salesRemaining, 'vente')} réussie${meet.salesRemaining > 1 ? 's' : ''}`)
            if (meet.daysRemaining > 0) parts.push(`encore ${plural(meet.daysRemaining, 'jour')} d’ancienneté`)
            return { ratio, text: `${Math.min(stats.completed_sales, TRUST_THRESHOLDS.meetMinSales)}/${TRUST_THRESHOLDS.meetMinSales} ventes — ${parts.join(' et ')} avant de pouvoir demander la rencontre.` }
        }
        return null
    }

    const summary = [
        { label: stats.completed_sales > 1 ? 'Ventes réussies' : 'Vente réussie', value: stats.completed_sales },
        { label: 'Note moyenne', value: stats.review_count > 0 ? `${stats.average_rating.toFixed(1)}/5` : '—' },
        { label: 'Avis clients', value: stats.review_count },
        { label: 'Sans réponse', value: unanswered.length },
    ]

    return (
        <div className="mx-auto max-w-2xl space-y-6 px-1">
            <div>
                <h2 className="text-xl font-black uppercase italic tracking-tighter dark:text-white">Mayombe <span className="text-orange-500">Confiance</span></h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Vos badges rassurent les acheteurs. Ils sont <strong>gratuits</strong> : ils ne s’achètent pas, ils se gagnent en livrant bien vos clients.
                </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {summary.map(c => (
                    <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <p className="text-2xl font-black tracking-tighter dark:text-white">{c.value}</p>
                        <p className="mt-0.5 text-[10px] font-bold uppercase tracking-widest text-slate-500">{c.label}</p>
                    </div>
                ))}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <strong className="text-slate-900 dark:text-white">Comment une vente compte ?</strong> Quand vous remettez le colis, demandez au client son
                <strong> code de livraison</strong> (6 caractères) et tapez-le dans
                {onNavigate ? (
                    <button type="button" onClick={() => onNavigate('orders')} className="mx-1 cursor-pointer font-bold text-orange-600 hover:underline">Mes commandes</button>
                ) : ' Mes commandes '}
                : la commande passe « livrée » et compte comme vente réussie. Une commande annulée ne compte pas.
            </div>

            {/* Badges */}
            <section className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-widest text-slate-500">Vos badges</h3>
                {TRUST_BADGES.map(def => {
                    const Icon = TRUST_BADGE_ICONS[def.id]
                    const has = earned.has(def.id)
                    const prog = progressFor(def.id)
                    return (
                        <div key={def.id} className={`rounded-2xl border bg-white p-4 dark:bg-slate-900 ${has ? 'border-emerald-200 dark:border-emerald-500/30' : 'border-slate-200 dark:border-slate-800'}`}>
                            <div className="flex items-start gap-3">
                                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${has ? def.tone : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-800'}`}>
                                    <Icon size={18} aria-hidden />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-bold dark:text-white">{def.label}</p>
                                        {has ? (
                                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                                                <CheckCircle2 size={11} /> Obtenu
                                            </span>
                                        ) : (
                                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500 dark:bg-slate-800">À obtenir</span>
                                        )}
                                        {def.automatic && <span className="text-[10px] text-slate-500">automatique</span>}
                                    </div>
                                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                                        {has
                                            ? def.id === 'met' && stats.met_method ? `Rencontre ${MEET_MODE_LABEL[stats.met_method]} validée par l’équipe.` : def.meaning
                                            : def.howTo}
                                    </p>
                                    {prog && (
                                        <>
                                            <ProgressBar ratio={prog.ratio} />
                                            <p className="mt-1 text-[11px] font-semibold text-slate-500">{prog.text}</p>
                                        </>
                                    )}

                                    {/* Identité : renvoi vers la vérification existante */}
                                    {def.id === 'verified' && !has && onNavigate && (
                                        <button type="button" onClick={() => onNavigate('verification')}
                                            className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[11px] font-black uppercase text-orange-600 hover:underline">
                                            {overview?.verificationStatus === 'pending' ? 'Vérification en cours — voir' : 'Faire vérifier mon identité'} <ChevronRight size={12} />
                                        </button>
                                    )}

                                    {/* Rencontre : demande gratuite */}
                                    {def.id === 'met' && !has && (openReq || meet?.eligible) && (
                                        <div className="mt-3">
                                            {openReq ? (
                                                <div className="rounded-xl bg-sky-50 p-3 text-xs text-sky-800 dark:bg-sky-500/10 dark:text-sky-200">
                                                    <p className="flex items-center gap-1.5 font-bold">
                                                        <Clock size={13} />
                                                        {openReq.status === 'scheduled'
                                                            ? `Rencontre acceptée (${MEET_MODE_LABEL[openReq.mode]})${openReq.scheduled_at ? ` : rendez-vous le ${fmtDate(openReq.scheduled_at)}` : ' : l’équipe vous appelle pour fixer le jour'}`
                                                            : `Demande envoyée (${MEET_MODE_LABEL[openReq.mode]}) — l’équipe va vous contacter`}
                                                    </p>
                                                    {openReq.admin_note && <p className="mt-1">{openReq.admin_note}</p>}
                                                    {openReq.status === 'pending' && (
                                                        <button type="button" onClick={cancelRequest} disabled={sending}
                                                            className="mt-2 cursor-pointer text-[11px] font-bold text-slate-500 hover:text-red-600 disabled:opacity-50">
                                                            Annuler ma demande
                                                        </button>
                                                    )}
                                                </div>
                                            ) : (
                                                <>
                                                    {req?.status === 'refused' && (
                                                        <p className="mb-2 rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
                                                            Dernière demande non validée{req.admin_note ? ` : ${req.admin_note}` : '.'} Vous pouvez refaire une demande.
                                                        </p>
                                                    )}
                                                    <p className="mb-2 text-[11px] font-bold text-slate-500">Demander une rencontre (gratuit) :</p>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        {([
                                                            { id: 'in_person', label: 'En personne', sub: 'Un membre de l’équipe vient vous voir', Icon: Users },
                                                            { id: 'video', label: 'Appel vidéo', sub: 'Vous montrez votre boutique en direct', Icon: Video },
                                                        ] as const).map(o => (
                                                            <button key={o.id} type="button" onClick={() => setMode(o.id)} aria-pressed={mode === o.id}
                                                                className={`cursor-pointer rounded-xl border p-3 text-left transition-colors duration-200 ${mode === o.id ? 'border-orange-500 bg-orange-50 dark:bg-orange-500/10' : 'border-slate-200 hover:border-orange-300 dark:border-slate-700'}`}>
                                                                <o.Icon size={16} className="text-orange-500" aria-hidden />
                                                                <p className="mt-1 text-xs font-bold dark:text-white">{o.label}</p>
                                                                <p className="text-[10px] leading-snug text-slate-500">{o.sub}</p>
                                                            </button>
                                                        ))}
                                                    </div>
                                                    {mode && (
                                                        <div className="mt-2 space-y-2">
                                                            <textarea value={note} onChange={e => setNote(e.target.value.slice(0, 500))} rows={2}
                                                                aria-label="Vos disponibilités"
                                                                placeholder="Vos disponibilités, votre quartier… (facultatif)"
                                                                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs focus:outline-none focus:ring-2 focus:ring-orange-500/30 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                                                            <p className="text-[10px] leading-snug text-slate-500">
                                                                Pendant la rencontre, l’équipe vous pose quelques questions sur votre activité (depuis quand, où, livraison, réclamations).
                                                                {mode === 'video' && ' En vidéo, montrez vos produits et votre lieu de vente : un simple appel sans image ne suffit pas.'}
                                                            </p>
                                                            <button type="button" onClick={sendRequest} disabled={sending}
                                                                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-[11px] font-black uppercase text-white hover:bg-orange-600 disabled:opacity-50">
                                                                {sending && <Loader2 size={12} className="animate-spin" />} Envoyer ma demande
                                                            </button>
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )
                })}
            </section>

            {/* Avis */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-1 flex items-center gap-2">
                    <Star size={16} className="text-amber-500" aria-hidden />
                    <h3 className="text-sm font-bold dark:text-white">Avis de vos clients</h3>
                </div>
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                    Seuls les clients qui ont reçu leur commande peuvent noter. Les avis ne peuvent pas être supprimés : répondez à chacun, même aux critiques — les acheteurs lisent vos réponses.
                </p>
                {reviews.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">Pas encore d’avis. Ils arrivent après vos premières livraisons avec code.</p>
                ) : (
                    <>
                        {unanswered.length > 0 && (
                            <div className="mb-3">
                                <p className="mb-1 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-orange-600">
                                    <MessageSquareReply size={12} /> À répondre ({unanswered.length})
                                </p>
                                {unanswered.map(r => <VendorReviewCard key={r.id} review={r} onReplied={() => void load()} />)}
                            </div>
                        )}
                        {answered.length > 0 && (
                            <div>
                                <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-slate-500">Déjà répondus</p>
                                {answered.slice(0, 10).map(r => <VendorReviewCard key={r.id} review={r} />)}
                            </div>
                        )}
                        {profile?.id && (
                            <a href={`/store/${profile.id}?tab=reviews`} target="_blank" rel="noopener noreferrer"
                                className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-orange-600 hover:underline">
                                Voir les avis sur ma boutique <ChevronRight size={12} />
                            </a>
                        )}
                    </>
                )}
            </section>
        </div>
    )
}
