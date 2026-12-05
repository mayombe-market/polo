'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import { MessageSquareWarning, X, CheckCircle2, Loader2 } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { submitSiteReport, type SiteReportKind } from '@/app/actions/siteReports'

const KINDS: { value: SiteReportKind; label: string }[] = [
    { value: 'site', label: 'Problème sur le site' },
    { value: 'produit', label: 'Problème avec un produit ou un vendeur' },
    { value: 'suggestion', label: 'Suggestion / idée' },
    { value: 'autre', label: 'Autre' },
]

/**
 * Bouton « Signaler un problème / Donner votre avis » + fenêtre d'envoi.
 * `productId` : signalement depuis une fiche produit (sujet pré-sélectionné).
 */
export default function ReportProblem({
    productId,
    label = 'Signaler un problème / Donner votre avis',
    className,
    onOpen,
}: {
    productId?: string
    label?: string
    className?: string
    /** Appelé à l'ouverture (ex. fermer le menu) */
    onOpen?: () => void
}) {
    const [open, setOpen] = useState(false)
    return (
        <>
            <button
                type="button"
                onClick={() => { onOpen?.(); setOpen(true) }}
                className={className ?? 'inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-orange-500 underline underline-offset-2 cursor-pointer'}
            >
                <MessageSquareWarning size={15} aria-hidden="true" />
                {label}
            </button>
            {open && <ReportModal productId={productId} onClose={() => setOpen(false)} />}
        </>
    )
}

function ReportModal({ productId, onClose }: { productId?: string; onClose: () => void }) {
    const pathname = usePathname()
    const { user, profile } = useAuth()
    const [kind, setKind] = useState<SiteReportKind>(productId ? 'produit' : 'site')
    const [message, setMessage] = useState('')
    const [contact, setContact] = useState('')
    const [website, setWebsite] = useState('') // piège à robots (invisible)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [done, setDone] = useState(false)
    const [mounted, setMounted] = useState(false)

    useEffect(() => { setMounted(true) }, [])
    useEffect(() => {
        const prefill = (profile as { phone?: string | null } | null)?.phone || user?.email || ''
        if (prefill) setContact(c => c || prefill)
    }, [user, profile])
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
        document.addEventListener('keydown', onKey)
        const prev = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
    }, [onClose])

    const send = async () => {
        if (sending) return
        setError(null)
        if (message.trim().length < 3) { setError('Écrivez votre message (au moins quelques mots).'); return }
        setSending(true)
        try {
            const res = await submitSiteReport({
                kind,
                message,
                contact,
                pagePath: `${window.location.pathname}${window.location.search}` || pathname,
                productId,
                website,
            })
            if ('error' in res) setError(res.error)
            else setDone(true)
        } catch {
            setError('Envoi impossible. Vérifiez votre connexion et réessayez.')
        } finally {
            setSending(false)
        }
    }

    if (!mounted) return null

    return createPortal(
        <div className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="report-title"
                className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                        <h2 id="report-title" className="text-lg font-black text-slate-900 dark:text-white">
                            {productId ? 'Signaler ce produit' : 'Signaler un problème'}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Un souci, une remarque, une idée ? L’équipe Mayombe Market lit tous les messages.
                        </p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Fermer" className="w-10 h-10 shrink-0 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer">
                        <X size={18} />
                    </button>
                </div>

                {done ? (
                    <div className="text-center py-6">
                        <CheckCircle2 size={44} className="mx-auto text-emerald-500 mb-3" aria-hidden="true" />
                        <p className="font-black text-slate-900 dark:text-white">Merci, message envoyé !</p>
                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                            {contact.trim() ? 'Nous vous recontacterons si besoin.' : 'Nous allons l’étudier rapidement.'}
                        </p>
                        <button type="button" onClick={onClose} className="mt-5 w-full py-3 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold cursor-pointer">
                            Fermer
                        </button>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div>
                            <label htmlFor="report-kind" className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 block">Sujet</label>
                            <select
                                id="report-kind"
                                value={kind}
                                onChange={e => setKind(e.target.value as SiteReportKind)}
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 dark:text-white text-base outline-none focus:ring-2 focus:ring-orange-400"
                            >
                                {KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="report-message" className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 block">Votre message</label>
                            <textarea
                                id="report-message"
                                value={message}
                                onChange={e => setMessage(e.target.value)}
                                rows={5}
                                maxLength={2000}
                                placeholder="Expliquez ce qui se passe ou ce que vous voulez nous dire…"
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 dark:text-white text-base outline-none focus:ring-2 focus:ring-orange-400 resize-y"
                            />
                        </div>
                        <div>
                            <label htmlFor="report-contact" className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 block">
                                Téléphone ou e-mail <span className="normal-case font-semibold">(facultatif, pour vous répondre)</span>
                            </label>
                            <input
                                id="report-contact"
                                value={contact}
                                onChange={e => setContact(e.target.value)}
                                maxLength={120}
                                placeholder="06 123 45 67"
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 dark:text-white text-base outline-none focus:ring-2 focus:ring-orange-400"
                            />
                        </div>
                        {/* Piège à robots : invisible pour les humains */}
                        <input
                            type="text"
                            tabIndex={-1}
                            autoComplete="off"
                            aria-hidden="true"
                            value={website}
                            onChange={e => setWebsite(e.target.value)}
                            className="absolute -left-[9999px] w-px h-px opacity-0"
                            name="website"
                        />
                        {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
                        <button
                            type="button"
                            onClick={send}
                            disabled={sending}
                            className="w-full py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-black flex items-center justify-center gap-2 cursor-pointer"
                        >
                            {sending ? <><Loader2 size={18} className="animate-spin" /> Envoi…</> : 'Envoyer'}
                        </button>
                    </div>
                )}
            </div>
        </div>,
        document.body,
    )
}
