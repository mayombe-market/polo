'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, MessageSquareWarning, CheckCircle2, RotateCcw, Phone } from 'lucide-react'
import { toast } from 'sonner'
import { adminListSiteReports, adminSetSiteReportStatus, type SiteReportRow } from '@/app/actions/siteReports'
import { formatAdminDateTime } from '@/lib/formatDateTime'

type Filter = 'nouveau' | 'traite' | 'tous'

export default function AdminSignalementsPage() {
    const [rows, setRows] = useState<SiteReportRow[] | null>(null)
    const [tableMissing, setTableMissing] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [filter, setFilter] = useState<Filter>('nouveau')
    const [busyId, setBusyId] = useState<string | null>(null)

    const load = useCallback(async () => {
        const res = await adminListSiteReports()
        if ('error' in res) { setError(res.error); setRows([]); return }
        setError(null)
        setTableMissing(!!res.tableMissing)
        setRows(res.rows)
    }, [])

    useEffect(() => { void load() }, [load])

    const toggle = async (r: SiteReportRow) => {
        setBusyId(r.id)
        const next = r.status === 'traite' ? 'nouveau' : 'traite'
        const res = await adminSetSiteReportStatus(r.id, next)
        setBusyId(null)
        if ('error' in res) { toast.error(res.error); return }
        setRows(prev => prev?.map(x => x.id === r.id ? { ...x, status: next, handled_at: next === 'traite' ? new Date().toISOString() : null } : x) ?? null)
        toast.success(next === 'traite' ? 'Marqué comme traité' : 'Remis en « nouveau »')
    }

    const counts = {
        nouveau: rows?.filter(r => r.status === 'nouveau').length ?? 0,
        traite: rows?.filter(r => r.status === 'traite').length ?? 0,
        tous: rows?.length ?? 0,
    }
    const shown = (rows || []).filter(r => filter === 'tous' || r.status === filter)

    return (
        <div className="p-4 md:p-8 max-w-4xl mx-auto">
            <div className="flex items-center gap-3 mb-2">
                <MessageSquareWarning className="text-orange-500" size={26} aria-hidden="true" />
                <h1 className="text-2xl font-black text-slate-900 dark:text-white">Signalements</h1>
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
                Messages envoyés par les visiteurs avec « Signaler un problème / Donner votre avis ». Chaque nouveau message vous est aussi envoyé par e-mail.
            </p>

            {tableMissing && (
                <div role="status" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-4 text-sm text-amber-900 dark:text-amber-200">
                    La table des signalements n’existe pas encore : appliquez le fichier <strong>supabase-migration-signalements.sql</strong> dans Supabase.
                    En attendant, les messages arrivent seulement par e-mail.
                </div>
            )}
            {error && <p role="alert" className="mb-4 text-sm font-semibold text-red-600">{error}</p>}

            <div className="flex gap-2 mb-5 flex-wrap">
                {(['nouveau', 'traite', 'tous'] as Filter[]).map(f => (
                    <button
                        key={f}
                        type="button"
                        onClick={() => setFilter(f)}
                        className={`px-4 py-2 rounded-full text-sm font-bold cursor-pointer transition-colors ${filter === f ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
                    >
                        {f === 'nouveau' ? 'Nouveaux' : f === 'traite' ? 'Traités' : 'Tous'} ({counts[f]})
                    </button>
                ))}
            </div>

            {rows === null ? (
                <div className="flex items-center gap-2 text-slate-500"><Loader2 className="animate-spin" size={18} /> Chargement…</div>
            ) : shown.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-10 text-center">Aucun message ici.</p>
            ) : (
                <ul className="space-y-3">
                    {shown.map(r => (
                        <li key={r.id} className={`rounded-2xl border p-4 ${r.status === 'nouveau' ? 'border-orange-200 bg-white dark:bg-slate-900 dark:border-orange-900/50' : 'border-slate-200 bg-slate-50 dark:bg-slate-900/50 dark:border-slate-800'}`}>
                            <div className="flex flex-wrap items-center gap-2 mb-2">
                                <span className="text-[11px] font-black uppercase tracking-wide px-2.5 py-1 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">{r.kindLabel}</span>
                                <span className="text-xs text-slate-400">{formatAdminDateTime(r.created_at)}</span>
                                {r.status === 'traite' && <span className="text-[11px] font-bold text-emerald-600">Traité</span>}
                            </div>
                            <p className="text-[15px] text-slate-900 dark:text-white whitespace-pre-line leading-relaxed">{r.message}</p>
                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                                <span>De : {r.user_label || 'Visiteur non connecté'}</span>
                                {r.contact && (
                                    <span className="inline-flex items-center gap-1"><Phone size={12} aria-hidden="true" /> {r.contact}</span>
                                )}
                                {r.product_id && (
                                    <Link href={`/product/${r.product_id}`} target="_blank" className="text-sky-600 hover:underline">
                                        Produit : {r.product_name || 'voir'}
                                    </Link>
                                )}
                                {r.page_url && !r.product_id && (
                                    <Link href={r.page_url} target="_blank" className="text-sky-600 hover:underline">Page : {r.page_url}</Link>
                                )}
                            </div>
                            <div className="mt-3">
                                <button
                                    type="button"
                                    onClick={() => toggle(r)}
                                    disabled={busyId === r.id}
                                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-50 ${r.status === 'nouveau' ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}
                                >
                                    {busyId === r.id ? <Loader2 size={15} className="animate-spin" /> : r.status === 'nouveau' ? <CheckCircle2 size={15} /> : <RotateCcw size={15} />}
                                    {r.status === 'nouveau' ? 'Marquer comme traité' : 'Remettre en nouveau'}
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
