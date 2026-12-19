'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, MessageCircleHeart, Share2 } from 'lucide-react'
import { submitSiteReport } from '@/app/actions/siteReports'
import { getMyShareCode, recordShareClick } from '@/app/actions/shares'
import { getOrCreateSessionId } from '@/lib/analytics'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'

/**
 * Page « Votre avis » (lien envoyé aux clients par e-mail / WhatsApp).
 * Les messages arrivent dans Admin → Signalements (sujet « Suggestion », page /ton-avis)
 * + e-mail d'alerte aux admins : même circuit que « Signaler un problème ».
 */

const TOPICS = [
    'Plus de produits',
    'Des produits moins chers',
    'Une catégorie qui manque',
    'La livraison',
    'Le paiement',
    'Le site est difficile à utiliser',
    'Plus de confiance dans les vendeurs',
] as const

const SITE = 'https://www.mayombe-market.com'
const SHARE_TEXT = `J'achète sur Mayombe Market : des boutiques du Congo, paiement Mobile Money, livraison à Brazzaville et Pointe-Noire. Regarde :`
const CODE_RE = /^[a-f0-9]{10}$/

export default function TonAvisClient() {
    const [topics, setTopics] = useState<string[]>([])
    const [message, setMessage] = useState('')
    const [contact, setContact] = useState('')
    const [website, setWebsite] = useState('') // piège à robots (invisible)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [done, setDone] = useState(false)

    // Code de partage : celui du lien de l'e-mail (?me=CODE), sinon celui de la personne connectée
    const [code, setCode] = useState<string | null>(null)
    useEffect(() => {
        let alive = true
        try {
            const me = new URLSearchParams(window.location.search).get('me') || ''
            if (CODE_RE.test(me)) { setCode(me); return }
        } catch { /* ignore */ }
        getSupabaseBrowserClient().auth.getSession()
            .then(({ data }) => (data.session ? getMyShareCode() : null))
            .then(c => { if (alive && c) setCode(c) })
            .catch(() => {})
        return () => { alive = false }
    }, [])

    const toggle = (t: string) => setTopics(prev => (prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]))

    const send = async () => {
        if (sending) return
        setError(null)
        const text = message.trim()
        if (text.length < 3 && topics.length === 0) {
            setError('Choisissez au moins un sujet ou écrivez quelques mots.')
            return
        }
        const full = [
            topics.length ? `À améliorer : ${topics.join(', ')}` : '',
            text,
        ].filter(Boolean).join('\n\n')
        setSending(true)
        try {
            const res = await submitSiteReport({ kind: 'suggestion', message: full, contact, pagePath: '/ton-avis', website })
            if ('error' in res) setError(res.error)
            else setDone(true)
        } catch {
            setError('Envoi impossible. Vérifiez votre connexion et réessayez.')
        } finally {
            setSending(false)
        }
    }

    const sharedLink = code ? `${SITE}/?ref=${code}&via=whatsapp` : SITE
    const shareUrl = `https://wa.me/?text=${encodeURIComponent(`${SHARE_TEXT} ${sharedLink}`)}`

    return (
        <main className="min-h-screen bg-stone-50 dark:bg-stone-950 px-4 py-8 sm:py-12">
            <div className="mx-auto max-w-xl">
                <div className="text-center mb-6">
                    <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-500/10">
                        <MessageCircleHeart size={28} className="text-orange-500" aria-hidden="true" />
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-black text-stone-900 dark:text-white">
                        Votre avis construit Mayombe Market
                    </h1>
                    <p className="mt-2 text-[15px] leading-relaxed text-stone-600 dark:text-stone-300">
                        Qu’est-ce qui vous a manqué ? Qu’est-ce qu’on doit améliorer ?
                        Dites-le-nous franchement : <b>nous lisons chaque message</b>, et c’est avec vos idées
                        que le site change.
                    </p>
                </div>

                <div className="rounded-3xl bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800 p-5 sm:p-6 shadow-sm">
                    {done ? (
                        <div className="text-center py-4">
                            <CheckCircle2 size={48} className="mx-auto text-emerald-500 mb-3" aria-hidden="true" />
                            <p className="text-lg font-black text-stone-900 dark:text-white">Merci ! Message bien reçu.</p>
                            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                                L’équipe va le lire. {contact.trim() ? 'Nous vous répondrons si besoin.' : ''}
                            </p>

                            <div className="mt-6 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 p-4 text-left">
                                <p className="font-bold text-stone-900 dark:text-white">Un dernier coup de main ?</p>
                                <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                                    Partagez Mayombe Market à un proche. Plus il y a de clients, plus les vendeurs ajoutent de produits, et plus vous avez de choix.
                                </p>
                                <a
                                    href={shareUrl}
                                    onClick={() => { void recordShareClick({ code, channel: 'whatsapp', page: '/ton-avis', sessionId: getOrCreateSessionId() }).catch(() => {}) }}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] py-3 font-black text-white cursor-pointer"
                                >
                                    <Share2 size={18} aria-hidden="true" /> Partager sur WhatsApp
                                </a>
                            </div>
                            <Link href="/marketplace" className="mt-4 inline-block text-sm font-bold text-orange-600 dark:text-orange-400">
                                Retour aux produits
                            </Link>
                        </div>
                    ) : (
                        <div className="space-y-5">
                            <fieldset>
                                <legend className="text-[11px] font-black uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2">
                                    Ce qu’on doit améliorer <span className="normal-case font-semibold">(touchez un ou plusieurs)</span>
                                </legend>
                                <div className="flex flex-wrap gap-2">
                                    {TOPICS.map(t => {
                                        const on = topics.includes(t)
                                        return (
                                            <button
                                                key={t}
                                                type="button"
                                                aria-pressed={on}
                                                onClick={() => toggle(t)}
                                                className={`min-h-[44px] rounded-full border px-4 text-sm font-semibold transition-colors cursor-pointer ${
                                                    on
                                                        ? 'border-orange-500 bg-orange-500 text-white'
                                                        : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-orange-300 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200'
                                                }`}
                                            >
                                                {t}
                                            </button>
                                        )
                                    })}
                                </div>
                            </fieldset>

                            <div>
                                <label htmlFor="avis-message" className="text-[11px] font-black uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5 block">
                                    Votre message
                                </label>
                                <textarea
                                    id="avis-message"
                                    value={message}
                                    onChange={e => setMessage(e.target.value)}
                                    rows={5}
                                    maxLength={1800}
                                    placeholder="Par exemple : « Je cherchais des chaussures pour enfant et je n’en ai pas trouvé. » ou « La livraison à Bacongo a pris trop de temps. »"
                                    className="w-full rounded-2xl bg-stone-50 dark:bg-stone-800 dark:text-white p-3.5 text-base outline-none focus:ring-2 focus:ring-orange-400 resize-y"
                                />
                            </div>

                            <div>
                                <label htmlFor="avis-contact" className="text-[11px] font-black uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5 block">
                                    Téléphone ou e-mail <span className="normal-case font-semibold">(facultatif, pour vous répondre)</span>
                                </label>
                                <input
                                    id="avis-contact"
                                    value={contact}
                                    onChange={e => setContact(e.target.value)}
                                    maxLength={120}
                                    placeholder="06 123 45 67"
                                    className="w-full rounded-2xl bg-stone-50 dark:bg-stone-800 dark:text-white p-3.5 text-base outline-none focus:ring-2 focus:ring-orange-400"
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
                                className="absolute -left-[9999px] h-px w-px opacity-0"
                                name="website"
                            />

                            {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}

                            <button
                                type="button"
                                onClick={send}
                                disabled={sending}
                                className="w-full rounded-2xl bg-orange-500 py-3.5 font-black text-white hover:bg-orange-600 disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                            >
                                {sending ? <><Loader2 size={18} className="animate-spin" /> Envoi…</> : 'Envoyer mon avis'}
                            </button>
                            <p className="text-center text-[12px] text-stone-400">
                                Votre message est lu par l’équipe Mayombe Market, il n’est pas publié sur le site.
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </main>
    )
}
