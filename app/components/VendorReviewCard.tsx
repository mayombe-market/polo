'use client'

import { useState } from 'react'
import { Flag, Loader2, Reply } from 'lucide-react'
import { toast } from 'sonner'
import StarRating from './StarRating'
import { flagReview, replyToReview } from '@/app/actions/ratings'

export type VendorReview = {
    id: string
    rating: number | null
    comment: string | null
    user_name: string | null
    created_at: string | null
    product_name?: string | null
    vendor_reply?: string | null
    vendor_reply_at?: string | null
}

const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR') : '')

/**
 * Avis vu par le vendeur : il peut répondre publiquement ou signaler un avis abusif.
 * Il ne peut ni supprimer l'avis ni changer la note (Mayombe Confiance).
 */
export default function VendorReviewCard({ review, onReplied }: { review: VendorReview; onReplied?: (id: string, reply: string) => void }) {
    const [reply, setReply] = useState(review.vendor_reply || '')
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState('')
    const [saving, setSaving] = useState(false)
    const [flagOpen, setFlagOpen] = useState(false)
    const [flagReason, setFlagReason] = useState('')
    const [flagged, setFlagged] = useState(false)

    const startEdit = () => { setDraft(reply); setEditing(true) }

    const saveReply = async () => {
        setSaving(true)
        const res = await replyToReview(review.id, draft)
        setSaving(false)
        if ('error' in res) { toast.error(res.error); return }
        setReply(draft.trim())
        setEditing(false)
        onReplied?.(review.id, draft.trim())
        toast.success('Réponse publiée sur votre boutique')
    }

    const sendFlag = async () => {
        setSaving(true)
        const res = await flagReview(review.id, flagReason)
        setSaving(false)
        if ('error' in res) { toast.error(res.error); return }
        setFlagged(true)
        setFlagOpen(false)
        toast.success('Signalement envoyé à l’équipe Mayombe')
    }

    return (
        <div className="py-3 border-b border-slate-100 dark:border-slate-800 last:border-0">
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-xs font-bold dark:text-white truncate">{review.user_name || 'Client'}</p>
                    <StarRating rating={review.rating || 0} size={12} />
                </div>
                <span className="text-[10px] text-slate-400 flex-shrink-0">{fmtDate(review.created_at)}</span>
            </div>
            {review.product_name && (
                <p className="text-[10px] font-bold text-orange-500 mt-1 truncate">📦 {review.product_name}</p>
            )}
            {review.comment && (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-1">{review.comment}</p>
            )}

            {reply && !editing && (
                <div className="mt-2 ml-3 pl-3 border-l-2 border-orange-200 dark:border-orange-900/50">
                    <p className="text-[9px] font-black uppercase text-orange-500 flex items-center gap-1"><Reply size={11} /> Votre réponse</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 italic leading-relaxed">{reply}</p>
                </div>
            )}

            {editing ? (
                <div className="mt-2 space-y-2">
                    <textarea
                        value={draft}
                        onChange={e => setDraft(e.target.value.slice(0, 1000))}
                        rows={3}
                        placeholder="Merci pour votre confiance…"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                    />
                    <p className="text-[10px] text-slate-400">Votre réponse est publique, sous l’avis du client. Restez courtois, même face à une critique.</p>
                    <div className="flex gap-2">
                        <button onClick={saveReply} disabled={saving || draft.trim().length < 2}
                            className="px-4 py-2 rounded-xl bg-orange-500 text-white text-[10px] font-black uppercase disabled:opacity-50 flex items-center gap-1.5">
                            {saving && <Loader2 size={12} className="animate-spin" />} Publier
                        </button>
                        <button onClick={() => setEditing(false)} className="px-4 py-2 rounded-xl text-slate-500 text-[10px] font-black uppercase">Annuler</button>
                    </div>
                </div>
            ) : flagOpen ? (
                <div className="mt-2 space-y-2">
                    <textarea
                        value={flagReason}
                        onChange={e => setFlagReason(e.target.value.slice(0, 500))}
                        rows={2}
                        placeholder="Pourquoi cet avis est-il abusif ou faux ?"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/30"
                    />
                    <p className="text-[10px] text-slate-400">L’équipe Mayombe examine le signalement. Un avis négatif mais honnête reste affiché.</p>
                    <div className="flex gap-2">
                        <button onClick={sendFlag} disabled={saving || flagReason.trim().length < 5}
                            className="px-4 py-2 rounded-xl bg-red-500 text-white text-[10px] font-black uppercase disabled:opacity-50 flex items-center gap-1.5">
                            {saving && <Loader2 size={12} className="animate-spin" />} Envoyer
                        </button>
                        <button onClick={() => setFlagOpen(false)} className="px-4 py-2 rounded-xl text-slate-500 text-[10px] font-black uppercase">Annuler</button>
                    </div>
                </div>
            ) : (
                <div className="mt-2 flex items-center gap-3">
                    <button onClick={startEdit} className="text-[10px] font-black uppercase text-orange-500 hover:text-orange-600 flex items-center gap-1 cursor-pointer">
                        <Reply size={12} /> {reply ? 'Modifier ma réponse' : 'Répondre'}
                    </button>
                    {flagged ? (
                        <span className="text-[10px] font-bold text-slate-400">Signalé</span>
                    ) : (
                        <button onClick={() => setFlagOpen(true)} className="text-[10px] font-bold text-slate-400 hover:text-red-500 flex items-center gap-1 cursor-pointer">
                            <Flag size={11} /> Signaler
                        </button>
                    )}
                </div>
            )}
        </div>
    )
}
