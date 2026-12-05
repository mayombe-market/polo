'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Mail, Send, Loader2, UserPlus, PackagePlus, CalendarDays, BarChart3, CheckCircle2, AlertTriangle, Clock, Megaphone, BellRing, ThumbsUp, ThumbsDown } from 'lucide-react'
import { toast } from 'sonner'
import {
    adminGetVendorEmailJournal,
    adminPreviewNextRun,
    adminSendVendorEmailPreview,
    type NextRunReport,
    type VendorEmailJournal,
} from '@/app/actions/vendorEmails'
import type { VendorEmailKind } from '@/lib/vendorLifecycleEmails'
import { formatAdminDateTime } from '@/lib/formatDateTime'

const KINDS: {
    kind: VendorEmailKind
    title: string
    when: string
    to: string
    icon: typeof Mail
    /** Liste « ce qui partira demain matin » ; null = e-mail envoyé sur événement, pas par le robot */
    next: keyof Pick<NextRunReport, 'newVendorAlerts' | 'firstProduct' | 'weeklyVendor' | 'weeklyAdmin' | 'adReminders'> | null
}[] = [
    {
        kind: 'admin_new_vendor',
        title: 'Nouveau vendeur inscrit',
        when: 'Tout de suite, à chaque inscription vendeur (avec son téléphone, pour l’appeler).',
        to: 'Toi (admin)',
        icon: UserPlus,
        next: 'newVendorAlerts',
    },
    {
        kind: 'first_product',
        title: 'Publiez votre premier produit',
        when: '2 jours puis 7 jours après la validation, si le vendeur n’a encore aucun produit en ligne (2 au maximum).',
        to: 'Vendeur vérifié sans produit',
        icon: PackagePlus,
        next: 'firstProduct',
    },
    {
        kind: 'weekly_vendor',
        title: 'Résumé de la semaine — vendeur',
        when: 'Chaque lundi vers 9 h : vues, visites, commandes, ventes et produits les plus vus.',
        to: 'Vendeurs vérifiés avec au moins 1 produit',
        icon: CalendarDays,
        next: 'weeklyVendor',
    },
    {
        kind: 'weekly_admin',
        title: 'Résumé de la semaine — admin',
        when: 'Chaque lundi vers 9 h : commandes, ventes, inscriptions et choses à faire.',
        to: 'Toi (admin)',
        icon: BarChart3,
        next: 'weeklyAdmin',
    },
    {
        kind: 'ad_paid_admin',
        title: 'Pub payée à valider',
        when: 'Tout de suite, dès qu’un vendeur a payé une pub : boutique, montant, opérateur, code de transaction et visuel.',
        to: 'Toi (admin)',
        icon: Megaphone,
        next: null,
    },
    {
        kind: 'ad_pending_reminder',
        title: 'Rappel : pubs en attente',
        when: 'Chaque matin vers 9 h, si une pub payée attend ta validation depuis plus de 24 h.',
        to: 'Toi (admin)',
        icon: BellRing,
        next: 'adReminders',
    },
    {
        kind: 'ad_approved',
        title: 'Pub validée',
        when: 'Dès que tu valides une pub : dates de diffusion et emplacement.',
        to: 'Vendeur',
        icon: ThumbsUp,
        next: null,
    },
    {
        kind: 'ad_rejected',
        title: 'Pub refusée',
        when: 'Dès que tu refuses une pub : avec le motif que tu as écrit.',
        to: 'Vendeur',
        icon: ThumbsDown,
        next: null,
    },
]

const KIND_LABEL: Record<VendorEmailKind, string> = {
    admin_new_vendor: 'Nouveau vendeur',
    first_product: 'Premier produit',
    weekly_vendor: 'Résumé vendeur',
    weekly_admin: 'Résumé admin',
    ad_paid_admin: 'Pub payée',
    ad_pending_reminder: 'Rappel pubs',
    ad_approved: 'Pub validée',
    ad_rejected: 'Pub refusée',
}

const DELIVERY: Record<string, { label: string; cls: string }> = {
    sent: { label: 'émis', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' },
    delivered: { label: 'délivré', cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
    opened: { label: 'ouvert', cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
    clicked: { label: 'lien cliqué', cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
    bounced: { label: 'adresse invalide', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
    blocked: { label: 'bloqué', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
    spam: { label: 'signalé spam', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
    unknown: { label: 'émis', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' },
}

export default function AdminEmailsPage() {
    const [journal, setJournal] = useState<VendorEmailJournal | null>(null)
    const [next, setNext] = useState<NextRunReport | null>(null)
    const [loading, setLoading] = useState(true)
    const [sending, setSending] = useState<VendorEmailKind | null>(null)

    const load = useCallback(async () => {
        setLoading(true)
        const [j, n] = await Promise.all([
            adminGetVendorEmailJournal().catch(() => null),
            adminPreviewNextRun().catch(() => null),
        ])
        if (j && 'error' in j) toast.error(j.error)
        else setJournal(j)
        if (n && !('error' in n)) setNext(n)
        setLoading(false)
    }, [])

    useEffect(() => { load() }, [load])

    const sendPreview = async (kind: VendorEmailKind, title: string) => {
        if (!confirm(`Recevoir sur ton adresse e-mail un exemple de « ${title} » ?`)) return
        setSending(kind)
        const res = await adminSendVendorEmailPreview(kind)
        setSending(null)
        if ('error' in res) toast.error(res.error)
        else {
            toast.success(`Exemple envoyé à ${res.to}`)
            load()
        }
    }

    const ready = journal?.ready ?? true
    const brevoReady = journal?.brevoReady ?? true

    return (
        <div className="max-w-4xl mx-auto p-4 md:p-8">
            <div className="mb-6">
                <h1 className="text-2xl font-black uppercase italic tracking-tighter dark:text-white flex items-center gap-2">
                    <Mail size={24} className="text-orange-500" />
                    E-mails automatiques
                </h1>
                <p className="text-[10px] font-bold uppercase text-slate-400 tracking-widest mt-1">
                    Envoyés par Brevo · chaque envoi est enregistré ici
                </p>
            </div>

            <div className={`mb-6 rounded-2xl border p-4 text-xs flex items-start gap-2 ${
                brevoReady && ready
                    ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-800/40 dark:bg-green-900/10 dark:text-green-300'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/40 dark:bg-amber-900/10 dark:text-amber-300'
            }`}>
                {brevoReady && ready ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertTriangle size={16} className="shrink-0" />}
                <span>
                    {!brevoReady
                        ? 'En attente de la clé Brevo sur Vercel : aucun e-mail ne part.'
                        : !ready
                            ? 'En attente de la migration SQL (journal des envois) : aucun e-mail ne part.'
                            : 'Actif. Le robot passe chaque matin vers 9 h 10 ; les alertes « nouveau vendeur » et « pub payée » et les e-mails de décision partent tout de suite.'}
                    {' '}Les relances « terminez votre vérification » sont suivies sur la page{' '}
                    <Link href="/admin/verifications" className="underline font-bold">Vérifications</Link>.
                </span>
            </div>

            <div className="grid gap-3 md:grid-cols-2 mb-8">
                {KINDS.map(k => {
                    const Icon = k.icon
                    const planned = next && k.next ? next[k.next] : []
                    return (
                        <div key={k.kind} className="rounded-2xl border border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col">
                            <div className="flex items-center gap-2 mb-2">
                                <div className="w-9 h-9 rounded-xl bg-orange-50 dark:bg-orange-900/20 flex items-center justify-center">
                                    <Icon size={18} className="text-orange-500" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-sm font-bold dark:text-white">{k.title}</p>
                                    <p className="text-[10px] text-slate-400">Pour : {k.to}</p>
                                </div>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-3">{k.when}</p>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 mb-3">
                                <p><b className="text-slate-700 dark:text-slate-200">{journal?.totals[k.kind] ?? 0}</b> envoyé{(journal?.totals[k.kind] ?? 0) > 1 ? 's' : ''} au total</p>
                                {k.next && <p className="flex items-start gap-1">
                                    <Clock size={11} className="mt-0.5 shrink-0" />
                                    <span>
                                        Demain matin :{' '}
                                        {loading ? '…' : planned.length === 0 ? 'rien à envoyer' : `${planned.length} e-mail${planned.length > 1 ? 's' : ''}`}
                                        {(k.kind === 'weekly_vendor' || k.kind === 'weekly_admin') && !loading && planned.length === 0 ? ' (seulement le lundi)' : ''}
                                    </span>
                                </p>}
                                {planned.length > 0 && (
                                    <ul className="pl-4 list-disc">
                                        {planned.slice(0, 6).map(p => <li key={p} className="break-words">{p}</li>)}
                                        {planned.length > 6 && <li>et {planned.length - 6} autre(s)</li>}
                                    </ul>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => sendPreview(k.kind, k.title)}
                                disabled={sending !== null || !brevoReady || !ready}
                                className="mt-auto self-start flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-[11px] font-bold transition-colors disabled:opacity-50 cursor-pointer"
                            >
                                {sending === k.kind ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                                M’envoyer un exemple
                            </button>
                        </div>
                    )
                })}
            </div>

            <h2 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-3">Derniers envois</h2>
            {loading && !journal ? (
                <div className="flex justify-center py-10"><Loader2 className="animate-spin text-orange-500" /></div>
            ) : !journal || journal.rows.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">Aucun e-mail envoyé pour le moment.</p>
            ) : (
                <ul className="space-y-2">
                    {journal.rows.map((r, i) => {
                        const state = r.status === 'failed'
                            ? { label: 'échec', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' }
                            : DELIVERY[r.delivery || 'sent']
                        return (
                            <li key={`${r.sent_at}-${i}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-xl px-3 py-2">
                                <span className="text-slate-400 w-32 shrink-0">{formatAdminDateTime(r.sent_at)}</span>
                                <span className="font-bold dark:text-white">{KIND_LABEL[r.kind]}</span>
                                {r.trigger === 'preview' && <span className="text-[10px] font-bold uppercase text-slate-400">exemple</span>}
                                <span className="text-slate-500 dark:text-slate-400 break-all">
                                    {r.vendor_name && r.kind !== 'admin_new_vendor' ? `${r.vendor_name} · ` : ''}
                                    {r.kind === 'admin_new_vendor' && r.vendor_name ? `${r.vendor_name} → ` : ''}
                                    {r.email}
                                </span>
                                <span className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold ${state.cls}`}>{state.label}</span>
                                {r.status === 'failed' && r.error && <span className="w-full text-[11px] text-red-600">{r.error}</span>}
                            </li>
                        )
                    })}
                </ul>
            )}
        </div>
    )
}
