'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw, Share2, Users, MousePointerClick, Database } from 'lucide-react'
import { adminGetShareStats, type ShareStats } from '@/app/actions/shares'
import { formatAdminDateTime } from '@/lib/formatDateTime'

const CHANNEL_LABEL: Record<string, string> = {
    whatsapp: 'WhatsApp',
    facebook: 'Facebook',
    copy: 'Lien copié',
    native: 'Partage du téléphone',
    other: 'Autre',
}

export default function ShareTracking() {
    const [data, setData] = useState<ShareStats | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)

    const load = useCallback(async () => {
        setLoading(true)
        setError(null)
        const res = await adminGetShareStats()
        if ('error' in res) setError(res.error)
        else setData(res)
        setLoading(false)
    }, [])

    useEffect(() => { load() }, [load])

    return (
        <div>
            <div className="flex items-start justify-between gap-3 mb-4">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Qui partage Mayombe Market (bouton « Partager » des produits, des boutiques, des e-mails et de la page Avis),
                    et combien de personnes sont venues grâce à chaque partage. 90 derniers jours.
                    On ne voit pas ce qui est publié sur WhatsApp ou Facebook : seulement les clics et les visites.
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
                <div className="text-center py-16"><Loader2 size={24} className="animate-spin mx-auto text-orange-500" /></div>
            )}
            {error && <p className="text-sm text-red-600 font-bold py-6 text-center">{error}</p>}

            {data && !data.ready && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-900/10 dark:border-amber-800/40 p-4 text-sm text-amber-800 dark:text-amber-300 flex gap-2">
                    <Database size={16} className="shrink-0 mt-0.5" />
                    <span>Le traqueur attend son installation : appliquez le fichier <b>supabase-migration-partages.sql</b> dans Supabase (SQL Editor).</span>
                </div>
            )}

            {data?.ready && (
                <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                        {[
                            { icon: Share2, value: data.totals.shares, label: 'partages', cls: 'text-orange-600' },
                            { icon: Users, value: data.totals.sharers, label: 'personnes ont partagé', cls: 'text-slate-700 dark:text-white' },
                            { icon: MousePointerClick, value: data.totals.visits, label: 'visites grâce aux partages', cls: 'text-emerald-600' },
                            { icon: Share2, value: data.totals.anonymousShares, label: 'partages anonymes', cls: 'text-slate-400' },
                        ].map(t => (
                            <div key={t.label} className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                                <t.icon size={14} className={t.cls} />
                                <div className={`text-xl font-black mt-1 ${t.cls}`}>{t.value}</div>
                                <div className="text-[10px] font-bold uppercase text-slate-400">{t.label}</div>
                            </div>
                        ))}
                    </div>

                    {data.sharers.length === 0 ? (
                        <div className="text-center py-16 text-slate-400">
                            <Share2 size={40} className="mx-auto mb-3 opacity-30" />
                            <p className="text-sm font-bold">Aucun partage identifié pour le moment</p>
                        </div>
                    ) : (
                        <ul className="space-y-2">
                            {data.sharers.map((s, i) => (
                                <li key={s.code} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 p-3 flex items-center gap-3">
                                    <span className="w-7 h-7 shrink-0 rounded-full bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 text-xs font-black flex items-center justify-center">{i + 1}</span>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-sm font-bold truncate dark:text-white">{s.label}</p>
                                        <p className="text-[11px] text-slate-400 truncate">
                                            {s.shares} partage{s.shares > 1 ? 's' : ''}
                                            {Object.keys(s.channels).length > 0 && ` (${Object.entries(s.channels).map(([c, n]) => `${CHANNEL_LABEL[c] || c} ${n}`).join(', ')})`}
                                            {s.last_at && ` · ${formatAdminDateTime(s.last_at)}`}
                                        </p>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <div className={`text-lg font-black ${s.visits ? 'text-emerald-600' : 'text-slate-300'}`}>{s.visits}</div>
                                        <div className="text-[9px] font-bold uppercase text-slate-400">visite{s.visits > 1 ? 's' : ''}</div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
        </div>
    )
}
