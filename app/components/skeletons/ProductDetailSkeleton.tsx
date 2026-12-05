'use client'

import { useLayoutEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { getProductPreview, type ProductPreview } from '@/lib/productPreview'
import { formatNumber } from '@/lib/formatNumber'

/**
 * Écran d'attente de la fiche produit.
 * - Si on vient d'une carte produit : photo, nom et prix s'affichent tout de suite (lib/productPreview).
 * - Sinon (lien direct) : silhouette de la page avec le logo au centre de la photo.
 */
export default function ProductDetailSkeleton() {
    const params = useParams<{ id?: string }>()
    const [preview, setPreview] = useState<ProductPreview | null>(null)

    useLayoutEffect(() => {
        setPreview(getProductPreview(typeof params?.id === 'string' ? params.id : null))
    }, [params?.id])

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
                ) : (
                    <div className="absolute inset-0 flex items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/logo-mark.png" alt="" width={72} height={72} className="w-[72px] h-[72px] animate-pulse opacity-90" />
                    </div>
                )}
                {/* Petite barre de chargement en bas de la photo */}
                <div className="absolute inset-x-0 bottom-0 h-1 overflow-hidden bg-black/5">
                    <div className="h-full w-1/3 bg-[#16934E] mm-loading-bar" />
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

            <style>{`
                @keyframes mmLoadingBar { 0% { transform: translateX(-100%) } 100% { transform: translateX(300%) } }
                .mm-loading-bar { animation: mmLoadingBar 1.1s ease-in-out infinite; }
                @media (prefers-reduced-motion: reduce) { .mm-loading-bar { animation: none; width: 100% } }
            `}</style>
        </div>
    )
}
