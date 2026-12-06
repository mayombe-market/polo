'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, UserX, Send, Eye, X, Store, ShoppingBag, CircleHelp, CheckCircle2, AlertTriangle, Copy } from 'lucide-react'
import { toast } from 'sonner'
import {
    adminListIncompleteSignups,
    adminPreviewSignupReminder,
    adminSendSignupReminders,
} from '@/app/actions/incompleteSignups'
import type { IncompleteSignup } from '@/lib/incompleteSignups'
import { formatAdminDateTime } from '@/lib/formatDateTime'

type Filter = 'a_relancer' | 'vendeurs' | 'relances' | 'tous'

/** Doit rester égal à MAX_REMINDERS_PER_ADMIN_CLICK (lib/incompleteSignups.ts) */
const MAX_PER_CLICK = 20

const canRemind = (r: IncompleteSignup) => r.email_confirmed && !r.reminder

function IntentBadge({ intent }: { intent: IncompleteSignup['intent'] }) {
    if (intent === 'vendor') {
        return <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300"><Store size={12} aria-hidden="true" /> Vendeur</span>
    }
    if (intent === 'buyer') {
        return <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2.5 py-1 rounded-full bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"><ShoppingBag size={12} aria-hidden="true" /> Acheteur</span>
    }
    return <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"><CircleHelp size={12} aria-hidden="true" /> Pas précisé</span>
}

export default function AdminInscriptionsPage() {
    const [rows, setRows] = useState<IncompleteSignup[] | null>(null)
    const [emailEnabled, setEmailEnabled] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [filter, setFilter] = useState<Filter>('a_relancer')
    const [selected, setSelected] = useState<Set<string>>(new Set())
    const [sending, setSending] = useState(false)
    const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)

    const load = useCallback(async () => {
        const res = await adminListIncompleteSignups()
        if ('error' in res) { setError(res.error); setRows([]); return }
        setError(null)
        setEmailEnabled(res.emailEnabled)
        setRows(res.rows)
        setSelected(new Set())
    }, [])

    useEffect(() => { void load() }, [load])

    const counts = useMemo(() => {
        const r = rows || []
        return {
            a_relancer: r.filter(canRemind).length,
            vendeurs: r.filter(x => x.intent === 'vendor').length,
            relances: r.filter(x => x.reminder).length,
            tous: r.length,
        }
    }, [rows])

    const shown = (rows || []).filter(r =>
        filter === 'tous' ? true
            : filter === 'a_relancer' ? canRemind(r)
                : filter === 'vendeurs' ? r.intent === 'vendor'
                    : !!r.reminder,
    )
    const shownSelectable = shown.filter(canRemind)

    const toggle = (id: string) => setSelected(prev => {
        const n = new Set(prev)
        if (n.has(id)) n.delete(id)
        else if (n.size < MAX_PER_CLICK) n.add(id)
        else toast.error(`${MAX_PER_CLICK} personnes au maximum à la fois.`)
        return n
    })

    const selectVisible = () => setSelected(new Set(shownSelectable.slice(0, MAX_PER_CLICK).map(r => r.id)))

    const send = async (ids: string[]) => {
        if (!ids.length || sending) return
        const ok = window.confirm(
            ids.length === 1
                ? 'Envoyer l’e-mail de relance à cette personne ?\n\nElle ne le recevra qu’une seule fois.'
                : `Envoyer l’e-mail de relance à ${ids.length} personnes ?\n\nChacune ne le recevra qu’une seule fois.`,
        )
        if (!ok) return
        setSending(true)
        const res = await adminSendSignupReminders(ids)
        setSending(false)
        if ('error' in res) { toast.error(res.error); return }
        if (res.sent) toast.success(`${res.sent} relance${res.sent > 1 ? 's' : ''} envoyée${res.sent > 1 ? 's' : ''}`)
        if (res.failed) toast.error(`${res.failed} non envoyée${res.failed > 1 ? 's' : ''} : ${res.errors.join(' · ')}`)
        await load()
    }

    const openPreview = async (intent: 'vendor' | 'buyer') => {
        const res = await adminPreviewSignupReminder(intent)
        if ('error' in res) { toast.error(res.error); return }
        setPreview(res)
    }

    const filterLabel: Record<Filter, string> = {
        a_relancer: 'À relancer',
        vendeurs: 'Vendeurs',
        relances: 'Déjà relancés',
        tous: 'Tous',
    }

    return (
        <div className="p-4 md:p-8 max-w-4xl mx-auto">
            <div className="flex items-center gap-3 mb-2">
                <UserX className="text-orange-500" size={26} aria-hidden="true" />
                <h1 className="text-2xl font-black text-slate-900 dark:text-white">Inscriptions non terminées</h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
                Personnes qui ont créé un compte (e-mail + mot de passe) mais n’ont jamais rempli la dernière page.
                Elles n’apparaissent ni dans les vendeurs, ni dans les clients.
            </p>

            <div className="mb-5 rounded-2xl border border-blue-200 dark:border-blue-900/50 bg-blue-50 dark:bg-blue-950/20 p-4 text-sm text-blue-900 dark:text-blue-200 leading-relaxed">
                <p><strong>Relance automatique :</strong> chaque matin, les comptes <strong>récents</strong> (créés il y a 1 à 7 jours, e-mail confirmé) reçoivent un e-mail « il ne reste qu’une étape ». <strong>Une seule fois</strong> par personne.</p>
                <p className="mt-1.5">Les comptes plus anciens ne sont <strong>jamais</strong> relancés automatiquement : c’est vous qui décidez ici.</p>
                <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" onClick={() => void openPreview('vendor')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-800 dark:text-blue-300 cursor-pointer hover:bg-blue-100/60">
                        <Eye size={14} aria-hidden="true" /> Voir l’e-mail (vendeur)
                    </button>
                    <button type="button" onClick={() => void openPreview('buyer')} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-800 dark:text-blue-300 cursor-pointer hover:bg-blue-100/60">
                        <Eye size={14} aria-hidden="true" /> Voir l’e-mail (client)
                    </button>
                </div>
            </div>

            {!emailEnabled && (
                <div role="status" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-4 text-sm text-amber-900 dark:text-amber-200">
                    L’envoi d’e-mails (Brevo) n’est pas configuré : aucune relance ne peut partir.
                </div>
            )}
            {error && <p role="alert" className="mb-4 text-sm font-semibold text-red-600">{error}</p>}

            <div className="flex gap-2 mb-4 flex-wrap">
                {(['a_relancer', 'vendeurs', 'relances', 'tous'] as Filter[]).map(f => (
                    <button
                        key={f}
                        type="button"
                        onClick={() => { setFilter(f); setSelected(new Set()) }}
                        className={`px-4 py-2 rounded-full text-sm font-bold cursor-pointer transition-colors ${filter === f ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
                    >
                        {filterLabel[f]} ({counts[f]})
                    </button>
                ))}
            </div>

            {shownSelectable.length > 0 && emailEnabled && (
                <div className="sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur p-3 shadow-sm">
                    <span className="text-sm font-bold text-slate-700 dark:text-slate-200 mr-auto">
                        {selected.size ? `${selected.size} sélectionné${selected.size > 1 ? 's' : ''}` : 'Cochez les personnes à relancer'}
                    </span>
                    {selected.size === 0 ? (
                        <button type="button" onClick={selectVisible} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                            Tout cocher{shownSelectable.length > MAX_PER_CLICK ? ` (${MAX_PER_CLICK} premiers)` : ''}
                        </button>
                    ) : (
                        <button type="button" onClick={() => setSelected(new Set())} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                            Tout décocher
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={!selected.size || sending}
                        onClick={() => void send([...selected])}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-black cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
                    >
                        {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} aria-hidden="true" />}
                        Relancer la sélection
                    </button>
                </div>
            )}

            {rows === null ? (
                <div className="flex items-center gap-2 text-slate-500"><Loader2 className="animate-spin" size={18} /> Chargement…</div>
            ) : shown.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-10 text-center">Personne ici.</p>
            ) : (
                <ul className="space-y-2.5">
                    {shown.map(r => {
                        const eligible = canRemind(r)
                        return (
                            <li key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex gap-3">
                                {eligible && emailEnabled ? (
                                    <input
                                        type="checkbox"
                                        checked={selected.has(r.id)}
                                        onChange={() => toggle(r.id)}
                                        aria-label={`Sélectionner ${r.email}`}
                                        className="w-5 h-5 mt-0.5 accent-orange-500 shrink-0 cursor-pointer"
                                    />
                                ) : <span className="w-5 shrink-0" />}
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                                        <span className="font-bold text-slate-900 dark:text-white break-all">{r.email}</span>
                                        <button
                                            type="button"
                                            onClick={() => { void navigator.clipboard.writeText(r.email).then(() => toast.success('E-mail copié'), () => toast.error('Copie impossible')) }}
                                            aria-label={`Copier ${r.email}`}
                                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                        >
                                            <Copy size={12} aria-hidden="true" /> Copier
                                        </button>
                                        <IntentBadge intent={r.intent} />
                                    </div>
                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                        <span>Créé le {formatAdminDateTime(r.created_at)}</span>
                                        <span className={r.email_confirmed ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}>
                                            {r.email_confirmed ? 'E-mail confirmé' : 'E-mail non confirmé'}
                                        </span>
                                        {r.last_sign_in_at && <span>Dernière connexion : {formatAdminDateTime(r.last_sign_in_at)}</span>}
                                    </div>
                                    {r.reminder && (
                                        <p className={`mt-1.5 inline-flex items-center gap-1 text-xs font-bold ${r.reminder.status === 'sent' ? 'text-green-700 dark:text-green-400' : 'text-red-600'}`}>
                                            {r.reminder.status === 'sent' ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
                                            {r.reminder.status === 'sent' ? 'Relancé' : 'Échec de la relance'} le {formatAdminDateTime(r.reminder.sent_at)}
                                            {r.reminder.trigger === 'auto' ? ' (automatique)' : ' (par vous)'}
                                        </p>
                                    )}
                                    {!r.email_confirmed && !r.reminder && (
                                        <p className="mt-1.5 text-xs text-slate-500">Pas de relance : l’adresse n’a jamais été confirmée (peut-être une faute de frappe).</p>
                                    )}
                                </div>
                                {eligible && emailEnabled && (
                                    <button
                                        type="button"
                                        disabled={sending}
                                        onClick={() => void send([r.id])}
                                        className="self-start shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 text-xs font-black cursor-pointer disabled:opacity-50 hover:bg-orange-50 dark:hover:bg-orange-950/30"
                                    >
                                        <Send size={13} aria-hidden="true" /> Relancer
                                    </button>
                                )}
                            </li>
                        )
                    })}
                </ul>
            )}

            {preview && (
                <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label="Aperçu de l’e-mail">
                    <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="flex items-center gap-3 p-4 border-b border-slate-200 dark:border-slate-800">
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-slate-500">Objet</p>
                                <p className="text-sm font-bold text-slate-900 dark:text-white">{preview.subject}</p>
                            </div>
                            <button type="button" onClick={() => setPreview(null)} aria-label="Fermer" className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer">
                                <X size={16} />
                            </button>
                        </div>
                        <iframe title="Aperçu de l’e-mail" srcDoc={preview.html} sandbox="" className="w-full flex-1 min-h-[60vh] bg-white" />
                    </div>
                </div>
            )}
        </div>
    )
}
