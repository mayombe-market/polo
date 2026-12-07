'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, Search, X } from 'lucide-react'
import { VENDOR_GUIDE, GUIDE_IMG_SIZES, type GuideQuestion } from '@/lib/vendorGuide'

const WHATSAPP = 'https://wa.me/242064488244'

function normalize(s: string) {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

/** Contenu d'une question : n'est monté (et ses images chargées) qu'à l'ouverture. */
function Answer({ item }: { item: GuideQuestion }) {
    return (
        <div className="px-4 pb-5 pt-1 space-y-4">
            <ol className="space-y-4">
                {item.steps.map((step, i) => {
                    const size = step.img ? GUIDE_IMG_SIZES[step.img] : undefined
                    return (
                        <li key={i} className="flex gap-3">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-orange-500 text-[11px] font-black text-white">
                                {i + 1}
                            </span>
                            <div className="min-w-0 flex-1 space-y-2">
                                <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">{step.text}</p>
                                {step.img && size && (
                                    <img
                                        src={`/guide-vendeur/${step.img}.webp`}
                                        alt={step.imgAlt || ''}
                                        width={size[0]}
                                        height={size[1]}
                                        loading="lazy"
                                        decoding="async"
                                        className="h-auto w-full max-w-[360px] rounded-2xl border border-slate-200 bg-slate-100 shadow-sm dark:border-slate-700 dark:bg-slate-800"
                                    />
                                )}
                            </div>
                        </li>
                    )
                })}
            </ol>
            {item.tip && (
                <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold leading-relaxed text-amber-900 dark:border-amber-800/50 dark:bg-amber-900/20 dark:text-amber-200">
                    💡 {item.tip}
                </p>
            )}
            {item.link && (
                <Link
                    href={item.link.href}
                    className="inline-flex items-center rounded-2xl bg-orange-500 px-4 py-2.5 text-xs font-black uppercase text-white hover:bg-orange-600"
                >
                    {item.link.label} →
                </Link>
            )}
        </div>
    )
}

export default function VendorGuide() {
    const [open, setOpen] = useState<string | null>(null)
    const [query, setQuery] = useState('')

    // Lien direct vers une question : /vendor/guide#mobile-money
    useEffect(() => {
        const id = decodeURIComponent(window.location.hash.slice(1))
        if (!id) return
        setOpen(id)
        requestAnimationFrame(() => document.getElementById(`q-${id}`)?.scrollIntoView({ block: 'start' }))
    }, [])

    const sections = useMemo(() => {
        const q = normalize(query.trim())
        if (!q) return VENDOR_GUIDE
        return VENDOR_GUIDE
            .map(s => ({
                ...s,
                questions: s.questions.filter(item =>
                    normalize(item.q).includes(q) || item.steps.some(st => normalize(st.text).includes(q)),
                ),
            }))
            .filter(s => s.questions.length > 0)
    }, [query])

    const toggle = (id: string) => {
        const next = open === id ? null : id
        setOpen(next)
        // Garde la question ouverte dans l'adresse (lien partageable), sans recharger la page
        window.history.replaceState(window.history.state, '', next ? `#${next}` : window.location.pathname)
    }

    return (
        <div className="mx-auto max-w-2xl px-4 pb-24 pt-6">
            <Link href="/vendor/dashboard" className="mb-4 inline-flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-orange-500">
                <ArrowLeft size={16} /> Retour à mon espace vendeur
            </Link>

            <h1 className="text-2xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white">
                Guide <span className="text-orange-500">vendeur</span>
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Touchez une question : la réponse s’ouvre, étape par étape, avec les écrans du site.
            </p>

            <div className="relative mt-5">
                <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                    type="search"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Chercher : photo, Mobile Money, livraison…"
                    className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-11 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                {query && (
                    <button type="button" onClick={() => setQuery('')} aria-label="Effacer la recherche" className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400">
                        <X size={16} />
                    </button>
                )}
            </div>

            {sections.length === 0 && (
                <p className="mt-8 text-center text-sm text-slate-500">
                    Aucune question ne correspond. Écrivez-nous sur{' '}
                    <a href={WHATSAPP} target="_blank" rel="noopener noreferrer" className="font-bold text-green-600">WhatsApp</a>.
                </p>
            )}

            <div className="mt-6 space-y-7">
                {sections.map(section => (
                    <section key={section.id}>
                        <h2 className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-500">
                            <span aria-hidden>{section.emoji}</span> {section.title}
                        </h2>
                        <div className="divide-y divide-slate-100 overflow-hidden rounded-3xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                            {section.questions.map(item => {
                                const isOpen = open === item.id
                                return (
                                    <div key={item.id} id={`q-${item.id}`} className="scroll-mt-20">
                                        <button
                                            type="button"
                                            onClick={() => toggle(item.id)}
                                            aria-expanded={isOpen}
                                            className="flex w-full items-center gap-3 px-4 py-4 text-left"
                                        >
                                            <span className={`flex-1 text-sm font-bold ${isOpen ? 'text-orange-600' : 'text-slate-800 dark:text-slate-100'}`}>
                                                {item.q}
                                            </span>
                                            <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                                        </button>
                                        {isOpen && <Answer item={item} />}
                                    </div>
                                )
                            })}
                        </div>
                    </section>
                ))}
            </div>

            <div className="mt-10 rounded-3xl bg-green-50 p-5 text-center dark:bg-green-900/20">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Vous ne trouvez pas votre réponse ?</p>
                <a
                    href={WHATSAPP}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-block rounded-2xl bg-green-600 px-5 py-2.5 text-xs font-black uppercase text-white hover:bg-green-700"
                >
                    Écrire sur WhatsApp · +242 06 448 82 44
                </a>
            </div>
        </div>
    )
}
