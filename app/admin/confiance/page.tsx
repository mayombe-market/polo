'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Handshake, Video, Users, Phone, MessageCircle, ShieldCheck, History, BadgeCheck } from 'lucide-react'
import { toast } from 'sonner'
import {
    adminListTrust,
    adminRevokeMetBadge,
    adminSetTrustRequestStatus,
    type AdminMetBadge,
    type AdminTrustLog,
    type AdminTrustRequest,
} from '@/app/actions/trustAdmin'
import { formatAdminDateTime } from '@/lib/formatDateTime'
import { TRUST_THRESHOLDS } from '@/lib/trustBadges'

type Status = AdminTrustRequest['status']
type Filter = 'todo' | 'scheduled' | 'approved' | 'refused' | 'all'

const STATUS: Record<Status, { label: string; cls: string }> = {
    pending: { label: 'Demandée', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
    scheduled: { label: 'Rencontre acceptée', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
    approved: { label: 'Faite · badge donné', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
    refused: { label: 'Refusée', cls: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
    cancelled: { label: 'Annulée par le vendeur', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
}

const ACTION_LABEL: Record<string, string> = {
    meeting_scheduled: 'Rencontre acceptée',
    met_badge_granted: 'Badge « Rencontré » donné',
    meeting_refused: 'Demande refusée',
    met_badge_revoked: 'Badge retiré',
    congrats_email_sent: 'E-mail de félicitations envoyé',
    congrats_email_failed: 'E-mail de félicitations non envoyé',
}

const monthsSince = (iso: string | null) => {
    if (!iso) return '—'
    const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
    return d < 31 ? `${d} j` : `${Math.floor(d / 30)} mois`
}

function RequestCard({ r, onDone }: { r: AdminTrustRequest; onDone: () => void }) {
    const open = r.status === 'pending' || r.status === 'scheduled'
    const [next, setNext] = useState<'scheduled' | 'approved' | 'refused' | ''>('')
    const [note, setNote] = useState('')
    const [when, setWhen] = useState('')
    const [saving, setSaving] = useState(false)
    const wa = r.whatsapp?.replace(/\D/g, '')

    const save = async () => {
        if (!next) return
        if (next === 'approved' && !window.confirm(`Confirmer que la rencontre avec ${r.shop} est faite ? Le badge sera donné et un message de félicitations lui sera envoyé.`)) return
        setSaving(true)
        const res = await adminSetTrustRequestStatus({ requestId: r.id, status: next, note, scheduledAt: when || null })
        setSaving(false)
        if ('error' in res) { toast.error(res.error); return }
        toast.success(next === 'approved'
            ? `Badge donné à ${r.shop}. Félicitations envoyées${res.emailSent ? ' (notification + e-mail)' : ' (notification)'}.`
            : next === 'scheduled' ? 'Rencontre acceptée : le vendeur est prévenu.' : 'Demande refusée : le vendeur est prévenu.')
        setNext(''); setNote(''); setWhen('')
        onDone()
    }

    return (
        <article className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="font-black text-slate-900 dark:text-white">{r.shop}</p>
                    <p className="text-xs text-slate-500">
                        {r.city || 'Ville ?'} · inscrit depuis {monthsSince(r.vendor_since)} · demandé le {formatAdminDateTime(r.created_at)}
                    </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-[11px] font-black uppercase ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {r.mode === 'video' ? <Video size={12} /> : <Users size={12} />} {r.mode === 'video' ? 'Appel vidéo' : 'En personne'}
                </span>
                <span className={`rounded-full px-2.5 py-1 font-bold ${r.stats.completed_sales >= TRUST_THRESHOLDS.meetMinSales ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'}`}>
                    {r.stats.completed_sales} ventes réussies
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {r.stats.review_count > 0 ? `${r.stats.average_rating.toFixed(1)}/5 (${r.stats.review_count} avis)` : 'Pas d’avis'}
                </span>
                {r.verified && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><ShieldCheck size={12} /> Identité vérifiée</span>}
            </div>

            {r.vendor_note && <p className="mt-2 rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200"><b>Message du vendeur :</b> {r.vendor_note}</p>}
            {r.admin_note && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300"><b>Votre note :</b> {r.admin_note}</p>}
            {r.status === 'scheduled' && r.scheduled_at && <p className="mt-1 text-xs font-bold text-sky-700 dark:text-sky-300">Rendez-vous : {formatAdminDateTime(r.scheduled_at)}</p>}

            {(r.phone || wa) && (
                <div className="mt-3 flex flex-wrap gap-2">
                    {r.phone && <a href={`tel:${r.phone.replace(/\s/g, '')}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:border-orange-300 dark:border-slate-700 dark:text-slate-200"><Phone size={13} /> Appeler</a>}
                    {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-green-500 px-3 text-xs font-bold text-white hover:bg-green-600"><MessageCircle size={13} /> WhatsApp</a>}
                </div>
            )}

            {open && (
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <label htmlFor={`st-${r.id}`} className="text-[11px] font-black uppercase tracking-wider text-slate-500">Changer le statut</label>
                    <select id={`st-${r.id}`} value={next} onChange={e => setNext(e.target.value as typeof next)}
                        className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-base font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                        <option value="">— Choisir —</option>
                        {r.status === 'pending' && <option value="scheduled">Rencontre acceptée</option>}
                        <option value="approved">Faite : donner le badge</option>
                        <option value="refused">Refusée</option>
                    </select>
                    {next === 'scheduled' && (
                        <input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} aria-label="Date du rendez-vous (facultatif)"
                            className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-base dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                    )}
                    {next && (
                        <textarea value={note} onChange={e => setNote(e.target.value.slice(0, 1000))} rows={2}
                            placeholder={next === 'refused' ? 'Motif du refus (envoyé au vendeur) — obligatoire' : next === 'approved' ? 'Ce que vous avez vu (interne, facultatif)' : 'Message au vendeur (facultatif)'}
                            className="block w-full rounded-xl border border-slate-200 bg-white p-3 text-base dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                    )}
                    {next && (
                        <button type="button" onClick={save} disabled={saving}
                            className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-black text-white disabled:opacity-50 ${next === 'refused' ? 'bg-red-600 hover:bg-red-700' : next === 'approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-sky-600 hover:bg-sky-700'}`}>
                            {saving && <Loader2 size={14} className="animate-spin" />}
                            {next === 'approved' ? 'Donner le badge et féliciter' : next === 'refused' ? 'Refuser la demande' : 'Accepter la rencontre'}
                        </button>
                    )}
                </div>
            )}
        </article>
    )
}

export default function AdminConfiancePage() {
    const [data, setData] = useState<{ requests: AdminTrustRequest[]; badges: AdminMetBadge[]; log: AdminTrustLog[] } | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [filter, setFilter] = useState<Filter>('todo')

    const load = useCallback(async () => {
        const res = await adminListTrust()
        if ('error' in res) { setError(res.error); return }
        setError(null)
        setData(res)
    }, [])
    useEffect(() => { void load() }, [load])

    const reqs = useMemo(() => data?.requests ?? [], [data])
    const counts = useMemo(() => ({
        todo: reqs.filter(r => r.status === 'pending').length,
        scheduled: reqs.filter(r => r.status === 'scheduled').length,
        approved: reqs.filter(r => r.status === 'approved').length,
        refused: reqs.filter(r => r.status === 'refused').length,
        all: reqs.length,
    }), [reqs])
    const shown = reqs.filter(r =>
        filter === 'all' ? true : filter === 'todo' ? r.status === 'pending' : r.status === filter)

    const revoke = async (b: AdminMetBadge) => {
        const reason = window.prompt(`Retirer le badge « Rencontré par Mayombe » à ${b.shop} ? Écrivez le motif :`)
        if (!reason) return
        const res = await adminRevokeMetBadge(b.id, reason)
        if ('error' in res) { toast.error(res.error); return }
        toast.success('Badge retiré, le vendeur est prévenu.')
        void load()
    }

    const tabs: { id: Filter; label: string }[] = [
        { id: 'todo', label: 'À traiter' },
        { id: 'scheduled', label: 'Acceptées' },
        { id: 'approved', label: 'Faites' },
        { id: 'refused', label: 'Refusées' },
        { id: 'all', label: 'Toutes' },
    ]

    return (
        <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
            <header>
                <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900 dark:text-white"><Handshake className="text-orange-500" /> Mayombe Confiance</h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Demandes de rencontre des vendeurs (possible à partir de {TRUST_THRESHOLDS.meetMinSales} ventes réussies et 1 mois). Acceptez la rencontre, puis passez-la en « Faite » : le badge est donné et le vendeur reçoit ses félicitations.
                </p>
            </header>

            {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}
            {!data && !error && <div className="flex justify-center py-16"><Loader2 className="animate-spin text-orange-500" /></div>}

            {data && (
                <>
                    <div className="flex flex-wrap gap-2" role="tablist">
                        {tabs.map(t => (
                            <button key={t.id} type="button" role="tab" aria-selected={filter === t.id} onClick={() => setFilter(t.id)}
                                className={`min-h-10 rounded-full px-4 text-xs font-black ${filter === t.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>
                                {t.label} ({counts[t.id]})
                            </button>
                        ))}
                    </div>

                    <section className="space-y-3">
                        {shown.length === 0
                            ? <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-700">Aucune demande ici.</p>
                            : shown.map(r => <RequestCard key={r.id} r={r} onDone={load} />)}
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><BadgeCheck size={16} className="text-sky-600" /> Vendeurs avec le badge « Rencontré » ({data.badges.length})</h2>
                        {data.badges.length === 0 ? <p className="mt-2 text-xs text-slate-500">Aucun pour l’instant.</p> : (
                            <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                                {data.badges.map(b => (
                                    <li key={b.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                                        <span className="min-w-0 dark:text-white"><b>{b.shop}</b> <span className="text-xs text-slate-500">· {b.method === 'video' ? 'vidéo' : 'en personne'} · {formatAdminDateTime(b.granted_at)}</span></span>
                                        <button type="button" onClick={() => revoke(b)} className="min-h-10 shrink-0 rounded-lg px-3 text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10">Retirer</button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>

                    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                        <h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><History size={16} /> Historique</h2>
                        {data.log.length === 0 ? <p className="mt-2 text-xs text-slate-500">Rien pour l’instant.</p> : (
                            <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                                {data.log.map(l => (
                                    <li key={l.id}><span className="text-slate-400">{formatAdminDateTime(l.created_at)}</span> · <b>{l.shop}</b> · {ACTION_LABEL[l.action] || l.action}{l.reason ? ` — ${l.reason}` : ''}</li>
                                ))}
                            </ul>
                        )}
                    </section>
                </>
            )}
        </main>
    )
}
