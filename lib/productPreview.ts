/**
 * Aperçu instantané de la fiche produit : quand on touche une carte produit, on garde
 * photo / nom / prix (déjà affichés sur la carte) pour les montrer tout de suite
 * pendant le chargement de la fiche, au lieu d'un écran gris.
 * Stockage : sessionStorage (onglet courant), 20 derniers produits.
 */
export interface ProductPreview {
    id: string
    name: string
    price: number
    image: string
    category?: string
}

const KEY = 'mm_product_preview'

export function rememberProductPreview(p: ProductPreview): void {
    try {
        const all = JSON.parse(sessionStorage.getItem(KEY) || '{}') as Record<string, ProductPreview>
        delete all[p.id]
        all[p.id] = p
        const ids = Object.keys(all)
        for (const old of ids.slice(0, Math.max(0, ids.length - 20))) delete all[old]
        sessionStorage.setItem(KEY, JSON.stringify(all))
    } catch { /* navigation privée / stockage plein : pas d'aperçu, pas grave */ }
}

export function getProductPreview(id: string | undefined | null): ProductPreview | null {
    if (!id) return null
    try {
        const all = JSON.parse(sessionStorage.getItem(KEY) || '{}') as Record<string, ProductPreview>
        return all[id] ?? null
    } catch {
        return null
    }
}
