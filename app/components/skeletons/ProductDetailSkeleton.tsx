'use client'

import { useLayoutEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { getProductPreview, type ProductPreview } from '@/lib/productPreview'
import { formatNumber } from '@/lib/formatNumber'
import { signalPageBusy } from '@/app/components/NavigationProgress'

/**
 * Écran d'attente de la fiche produit.
 * - Si on vient d'une carte produit : photo, nom et prix s'affichent tout de suite (lib/productPreview).
 * - Sinon (lien direct) : silhouette de la page.
 * Dans les deux cas : rond qui tourne + « Chargement… » sur la photo, et barre verte du haut active.
 */
export default function ProductDetailSkeleton() {
    const params = useParams<{ id?: string }>()
    const [preview, setPreview] = useState<ProductPreview | null>(null)

    useLayoutEffect(() => {
        setPreview(getProductPreview(typeof params?.id === 'string' ? params.id : null))
    }, [params?.id])

    // Garde la barre verte du haut active tant que la fiche se charge
    useLayoutEffect(() => {
        signalPageBusy(true)
        return () => signalPageBusy(false)
    }, [])

    const bar = 'bg-slate-100 dark:bg-slate-800 animate-pulse'

    return (
        <div
            className="max-w-lg mx-auto min-h-screen bg-white dark:bg-[#0A0A12] px-4 py-4"
            aria-busy="true"
            aria-label="Chargement du produit"
        >
            {/* Photo */}
            <div className="relative aspect-square rounded-[2.5rem] overflow-hidden bg-slate-100 dark:bg-slate-800 mb-5">
                {preview?.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview.image} alt={preview.name} className="absolute inset-0 w-full h-full object-cover" />
                ) : null}
                {/* Rond qui tourne + « Chargement… » au centre de la photo */}
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/10" role="status">
                    <div className="relative w-14 h-14 rounded-full bg-white/90 dark:bg-slate-900/90 shadow-lg flex items-center justify-center">
                        <span className="absolute inset-1.5 rounded-full border-[3px] border-[#16934E]/20 border-t-[#16934E] border-r-[#F5A524] animate-spin" />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-mark.png" alt="" width={24} height={24} className="w-6 h-6 rounded-md" />
                    </div>
                    <span className="px-3 py-1 rounded-full bg-white/90 dark:bg-slate-900/90 text-xs font-bold text-slate-700 dark:text-slate-200 shadow">Chargement…</span>
                </div>
            </div>

            {/* Vendeur */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-100 dark:border-slate-800 p-3 mb-5">
                <div className={`w-12 h-12 rounded-xl ${bar}`} />
                <div className="flex-1 space-y-2">
                    <div className={`h-3.5 w-32 rounded ${bar}`} />
                    <div className={`h-3 w-20 rounded ${bar}`} />
                </div>
            </div>

            {/* Catégorie + nom */}
            {preview ? (
                <>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">{preview.category || ' '}</p>
                    <h1 className="text-3xl font-black text-slate-900 dark:text-white leading-tight mb-4">{preview.name}</h1>
                </>
            ) : (
                <>
                    <div className={`h-3 w-28 rounded mb-3 ${bar}`} />
                    <div className={`h-7 w-3/4 rounded-lg mb-4 ${bar}`} />
                </>
            )}

            {/* Prix */}
            <div className="rounded-2xl border border-orange-100 dark:border-orange-900/40 bg-orange-50/60 dark:bg-orange-950/20 px-6 py-4 mb-5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange-500 mb-1">Prix</p>
                {preview && preview.price > 0 ? (
                    <p className="text-3xl font-black text-orange-600 dark:text-orange-400">
                        {formatNumber(preview.price)} <span className="text-lg font-bold text-orange-500 dark:text-orange-300">FCFA</span>
                    </p>
                ) : (
                    <div className="h-8 w-36 rounded-lg bg-orange-100 dark:bg-orange-900/30 animate-pulse" />
                )}
            </div>

            <div className={`h-14 w-full rounded-2xl ${bar}`} />

        </div>
    )
}
