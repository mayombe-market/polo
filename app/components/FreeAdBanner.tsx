'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Gift, X } from 'lucide-react'
import { FEATURES } from '@/lib/featureFlags'
import { getMyFreeAdStatus } from '@/app/actions/vendorAdCampaigns'

const DISMISS_KEY = 'mm_free_ad_banner_hidden_until'
const DISMISS_DAYS = 3

/**
 * Bandeau du tableau de bord vendeur : « Publicités offertes en ce moment ».
 * Affiché seulement si l'offre est active, que le vendeur n'a pas déjà une pub offerte
 * en cours, et qu'il a au moins un produit. Masquable 3 jours.
 */
export default function FreeAdBanner({ hasProducts }: { hasProducts: boolean }) {
    const [show, setShow] = useState(false)

    useEffect(() => {
        if (!FEATURES.freeAds || !hasProducts) return
        const until = Number(localStorage.getItem(DISMISS_KEY) || 0)
        if (until > Date.now()) return
        let alive = true
        getMyFreeAdStatus()
            .then(s => { if (alive && s.enabled && !s.hasOngoing) setShow(true) })
            .catch(() => {})
        return () => { alive = false }
    }, [hasProducts])

    if (!show) return null

    const hide = () => {
        localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_DAYS * 86_400_000))
        setShow(false)
    }

    return (
        <div className="mx-4 md:mx-8 mt-4 flex items-center gap-3 rounded-2xl border-2 border-green-300 dark:border-green-500/30 bg-green-50 dark:bg-green-500/10 px-4 py-3">
            <span className="w-10 h-10 rounded-xl bg-green-600 text-white flex items-center justify-center shrink-0">
                <Gift size={20} aria-hidden="true" />
            </span>
            <div className="flex-1 min-w-0">
                <p className="font-black text-green-900 dark:text-green-200 text-sm">Publicités offertes en ce moment</p>
                <p className="text-xs text-green-800/80 dark:text-green-200/80 leading-snug">
                    Mettez un de vos produits en vitrine sur la page d&apos;accueil, gratuitement.
                </p>
            </div>
            <Link
                href="/vendor/ad-campaigns"
                className="shrink-0 px-4 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-black transition-colors"
            >
                J&apos;en profite
            </Link>
            <button
                type="button"
                onClick={hide}
                aria-label="Masquer"
                className="shrink-0 w-9 h-9 -mr-1 rounded-full flex items-center justify-center text-green-700/70 hover:text-green-900 dark:text-green-300/70 cursor-pointer"
            >
                <X size={16} />
            </button>
        </div>
    )
}
