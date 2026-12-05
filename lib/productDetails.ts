/**
 * Caractéristiques d'un produit (étape 4 « Détails » du formulaire vendeur),
 * stockées dans products.listing_extras.details = [{ label, value }].
 */
export interface ProductDetail {
    label: string
    value: string
}

export function parseProductDetails(extras: unknown): ProductDetail[] {
    if (!extras || typeof extras !== 'object' || Array.isArray(extras)) return []
    const raw = (extras as { details?: unknown }).details
    if (!Array.isArray(raw)) return []
    return raw
        .map(d => {
            if (!d || typeof d !== 'object') return null
            const label = typeof (d as ProductDetail).label === 'string' ? (d as ProductDetail).label.trim() : ''
            const value = typeof (d as ProductDetail).value === 'string' ? (d as ProductDetail).value.trim() : ''
            return value ? { label, value } : null
        })
        .filter((d): d is ProductDetail => d !== null)
}
