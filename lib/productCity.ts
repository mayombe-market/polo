'use client'

/**
 * Ville affichée sous les cartes produit = ville de la BOUTIQUE (profiles.city).
 *
 * ⚠️ Ne pas utiliser `products.loc` : le site ne la remplit jamais, elle vaut
 * « Brazzaville » par défaut même pour les boutiques de Pointe-Noire.
 *
 * Les cartes d'une page demandent leur ville en même temps : on regroupe toutes
 * les demandes en une seule requête (un aller-retour par page), avec cache mémoire.
 */

import { useEffect, useState } from 'react'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'

export type ProductCityInfo = { city: string; deliversIntercity: boolean } | null

const cache = new Map<string, ProductCityInfo>()
const listeners = new Map<string, Set<(v: ProductCityInfo) => void>>()
let pending = new Set<string>()
let timer: ReturnType<typeof setTimeout> | null = null

/** « pointe noire », « POINTE-NOIRE » → « Pointe-Noire » ; « brazza » → « Brazzaville ». */
export function formatCityName(raw: string | null | undefined): string {
    const t = (raw || '').replace(/\s+/g, ' ').trim()
    if (!t) return ''
    const key = t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_-]+/g, '')
    if (key === 'pointenoire' || key === 'pnr' || key === 'pn') return 'Pointe-Noire'
    if (key === 'brazzaville' || key === 'brazza' || key === 'bzv') return 'Brazzaville'
    return t
        .split(/([\s-])/)
        .map((w) => (w.length > 1 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w))
        .join('')
}

function notify(id: string, v: ProductCityInfo) {
    cache.set(id, v)
    listeners.get(id)?.forEach((fn) => fn(v))
}

async function flush() {
    timer = null
    const ids = [...pending]
    pending = new Set()
    if (ids.length === 0) return
    try {
        const supabase = getSupabaseBrowserClient()
        for (let i = 0; i < ids.length; i += 100) {
            const chunk = ids.slice(i, i + 100)
            const { data, error } = await supabase
                .from('products')
                .select('id, seller:profiles!seller_id(city, delivers_intercity)')
                .in('id', chunk)
            if (error) throw error
            const found = new Set<string>()
            for (const row of (data || []) as Array<{ id: string; seller: unknown }>) {
                const s = (Array.isArray(row.seller) ? row.seller[0] : row.seller) as
                    | { city?: string | null; delivers_intercity?: boolean | null }
                    | null
                const city = formatCityName(s?.city)
                found.add(row.id)
                notify(row.id, city ? { city, deliversIntercity: s?.delivers_intercity === true } : null)
            }
            for (const id of chunk) if (!found.has(id)) notify(id, null)
        }
    } catch {
        // Réseau lent / erreur : on n'affiche simplement pas la ville (la carte reste intacte).
        for (const id of ids) cache.delete(id)
    }
}

/** Ville de la boutique d'un produit (null tant qu'inconnue ou si non renseignée). */
export function useProductCity(productId: string | undefined): ProductCityInfo {
    const [info, setInfo] = useState<ProductCityInfo>(() => (productId ? cache.get(productId) ?? null : null))

    useEffect(() => {
        if (!productId) return
        if (cache.has(productId)) {
            setInfo(cache.get(productId) ?? null)
        } else {
            pending.add(productId)
            if (!timer) timer = setTimeout(flush, 30)
        }
        let set = listeners.get(productId)
        if (!set) listeners.set(productId, (set = new Set()))
        set.add(setInfo)
        return () => {
            set!.delete(setInfo)
        }
    }, [productId])

    return info
}
