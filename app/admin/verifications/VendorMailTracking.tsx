'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, MailCheck, MailOpen, MousePointerClick, MailX, RefreshCw, ChevronDown, ChevronUp, Mail } from 'lucide-react'
import {
    adminGetVendorMailTracking,
    type MailState,
    type VendorMailTracking as Tracking,
} from '@/app/actions/vendorEmails'
import { formatAdminDateTime } from '@/lib/formatDateTime'

const STATE_UI: Record<MailState, { label: string; cls: string }> = {
    clicked: { label: 'Cliqué', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' },
    opened: { label: 'Ouvert', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' },
    delivered: { label: 'Reçu', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
    sent: { label: 'Envoyé', cls: 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' },
    delayed: { label: 'En cours', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' },
    bounced: { label: 'Non reçu', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
    spam: { label: 'Signalé spam', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
    unknown: { label: 'Inconnu', cls: 'bg-slate-100 text-slate-400 dark:bg-slate-800' },
}

function StateBadge({ state, untracked }: { state: MailState; untracked?: boolean }) {
    const ui = STATE_UI[state]
    return (
        <span
            className={`px-2 py-0.5 text-[10px] font-bold rounded-full whitespace-nowrap ${ui.cls}`}
            title={untracked && state === 'delivered' ? 'Envoyé avant l’activation du suivi des ouvertures : on sait seulement qu’il est arrivé.' : undefined}
        >
            {ui.label}{untracked && state === 'delivered' ? ' *' : ''}
        </span>
    )
}

export default function VendorMailTracking() {
    const [data, setData] = useState<Tracking | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [open, setOpen] = useState<string | null>(null)

    const load = useCallback(async () => {
        setLoading(true)
        setError(null)
        const res = await adminGetVendorMailTracking()
        if ('error' in res) setError(res.error)
        else setData(res)
        setLoading(false)
    }, [])

    useEffect(() => { load() }, [load])

    const rows = data?.rows ?? []
    const vendorsOpened = rows.filter(r => r.opened > 0).length
    const vendorsClicked = rows.filter(r => r.clicked > 0).length
    const vendorsFailed = rows.filter(r => r.failed > 0).length
    const hasUntracked = rows.some(r => r.mails.some(m => m.open_untracked && m.state === 'delivered'))

    return (
        <div>
            <div className="flex items-start justify-between gap-3 mb-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    E-mails reçus par chaque vendeur ces 90 derniers jours : commandes, relances, campagnes.
                    « Ouvert » est approximatif (certains téléphones l’indiquent tout seuls, d’autres le bloquent) ;
                    « Cliqué » est fiable.
                </p>
                <button
                    type="button"
                    onClick={load}
                    disabled={loading}
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold hover:bg-slate-200 disabled:opacity-60 cursor-pointer"
                >
                    <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Actualiser
                </button>
            </div>

            {loading && !data && (
                <div className="text-center py-16">
                    <Loader2 size={24} className="animate-spin mx-auto text-orange-500" />
                    <p className="text-[11px] text-slate-400 mt-2">Lecture des envois…</p>
                </div>
            )}

            {error && <p className="text-sm text-red-600 font-bold py-6 text-center">{error}</p>}

            {data && (
                <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                        {[
                            { icon: MailCheck, value: rows.length, label: 'vendeurs contactés', cls: 'text-slate-700 dark:text-white' },
                            { icon: MailOpen, value: vendorsOpened, label: 'ont ouvert', cls: 'text-blue-600' },
                            { icon: MousePointerClick, value: vendorsClicked, label: 'ont cliqué', cls: 'text-emerald-600' },
                            { icon: MailX, value: vendorsFailed, label: 'mail non reçu', cls: 'text-red-600' },
                        ].map(t => (
                            <div key={t.label} className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                                <t.icon size={14} className={t.cls} />
                                <div className={`text-xl font-black mt-1 ${t.cls}`}>{t.value}</div>
                                <div className="text-[10px] font-bold uppercase text-slate-400">{t.label}</div>
                            </div>
                        ))}
                    </div>

                    {data.partial && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 mb-3">
                            Une partie des envois n’a pas pu être lue (service d’envoi lent) : appuyez sur « Actualiser ».
                        </p>
                    )}

                    {rows.length === 0 && (
                        <div className="text-center py-16 text-slate-400">
                            <Mail size={40} className="mx-auto mb-3 opacity-30" />
                            <p className="text-sm font-bold">Aucun e-mail envoyé aux vendeurs ces 90 derniers jours</p>
                        </div>
                    )}

                    <ul className="space-y-2">
                        {rows.map(r => {
                            const isOpen = open === r.vendor_id
                            const last = r.mails[0]
                            return (
                                <li key={r.vendor_id} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden">
                                    <button
                                        type="button"
                                        onClick={() => setOpen(isOpen ? null : r.vendor_id)}
                                        className="w-full p-3 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-bold truncate dark:text-white">{r.name}</p>
                                            <p className="text-[11px] text-slate-400 truncate">
                                                {r.received} reçu{r.received > 1 ? 's' : ''}
                                                {' · '}<span className={r.opened ? 'text-blue-600 font-bold' : ''}>{r.opened} ouvert{r.opened > 1 ? 's' : ''}</span>
                                                {' · '}<span className={r.clicked ? 'text-emerald-600 font-bold' : ''}>{r.clicked} cliqué{r.clicked > 1 ? 's' : ''}</span>
                                                {r.failed > 0 && <span className="text-red-600 font-bold"> · {r.failed} non reçu{r.failed > 1 ? 's' : ''}</span>}
                                            </p>
                                        </div>
                                        {last && <StateBadge state={last.state} untracked={last.open_untracked} />}
                                        {isOpen ? <ChevronUp size={16} className="text-slate-400 shrink-0" /> : <ChevronDown size={16} className="text-slate-400 shrink-0" />}
                                    </button>
                                    {isOpen && (
                                        <div className="px-3 pb-3 border-t border-slate-100 dark:border-slate-800">
                                            <p className="text-[11px] text-slate-400 py-2 break-all">{r.email}</p>
                                            <ul className="space-y-1.5">
                                                {r.mails.map((m, i) => (
                                                    <li key={i} className="flex items-center gap-2 text-xs">
                                                        <StateBadge state={m.state} untracked={m.open_untracked} />
                                                        <span className="truncate flex-1 dark:text-slate-200">{m.subject}</span>
                                                        <span className="text-[10px] text-slate-400 whitespace-nowrap">{formatAdminDateTime(m.sent_at)}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                </li>
                            )
                        })}
                    </ul>

                    {hasUntracked && (
                        <p className="text-[10px] text-slate-400 mt-3">
                            * Envoyé avant l’activation du suivi des ouvertures (19 décembre 2026) : on sait seulement que le mail est arrivé.
                        </p>
                    )}
                </>
            )}
        </div>
    )
}
