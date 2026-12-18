'use client'

import { MapPin } from 'lucide-react'
import { useProductCity } from '@/lib/productCity'

/**
 * « 📍 Pointe-Noire · Livre partout » sous une carte produit.
 * Hauteur réservée dès le départ : la carte ne saute pas quand la ville arrive.
 */
export default function ProductCityLine({ productId, className = '' }: { productId?: string; className?: string }) {
    const info = useProductCity(productId)
    return (
        <p
            className={`flex h-4 min-w-0 items-center gap-1 text-[11px] leading-none text-stone-500 dark:text-stone-400 ${className}`}
            aria-hidden={info ? undefined : true}
        >
            {info && (
                <>
                    <MapPin size={11} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">
                        <span className="sr-only">Boutique à </span>
                        {info.city}
                        {info.deliversIntercity && <span className="text-emerald-600 dark:text-emerald-400"> · Livre partout</span>}
                    </span>
                </>
            )}
        </p>
    )
}
