import type { Metadata } from 'next'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { sanitizePageTitleSegment } from '@/lib/sanitizeUserDisplay'
import { withCloudinaryShareImage } from '@/lib/cloudinaryImageUrl'

const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await params
    if (!id || !UUID_RE.test(id)) {
        return { title: 'Produit' }
    }

    const cookieStore = await cookies()
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll()
                },
                setAll(cookiesToSet) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, options)
                        )
                    } catch {
                        /* ignore */
                    }
                },
            },
        }
    )

    // ⚠️ products n'a pas de colonne image_url : la demander faisait échouer toute la requête
    // (aperçu WhatsApp = « Produit » + logo au lieu de la photo).
    const { data } = await supabase
        .from('products')
        .select('name, description, img, images_gallery, price, seller:profiles!seller_id(shop_name, store_name, city)')
        .eq('id', id)
        .maybeSingle()
    const title = data?.name ? sanitizePageTitleSegment(String(data.name), 60) : 'Produit'
    const sellerRaw = (data as { seller?: unknown } | null)?.seller
    const seller = (Array.isArray(sellerRaw) ? sellerRaw[0] : sellerRaw) as { shop_name?: string | null; store_name?: string | null; city?: string | null } | null | undefined
    const shopName = seller?.shop_name?.trim() || seller?.store_name?.trim() || ''
    const price = typeof data?.price === 'number' && data.price > 0 ? `${data.price.toLocaleString('fr-FR').replace(/\u202f/g, ' ')} FCFA` : ''
    const facts = [price, shopName && `Boutique ${shopName}`, seller?.city?.trim()].filter(Boolean).join(' · ')
    const about = data?.description ? String(data.description).replace(/\s+/g, ' ').trim().slice(0, 160) : ''
    const description = [facts, about].filter(Boolean).join(' — ') || `${title} — disponible sur Mayombe Market`
    const gallery = Array.isArray(data?.images_gallery) ? (data!.images_gallery as unknown[]) : []
    const rawImage = (typeof data?.img === 'string' && data.img.trim()) || (typeof gallery[0] === 'string' ? (gallery[0] as string) : '')
    const image = rawImage ? withCloudinaryShareImage(rawImage) : null

    return {
        title,
        description,
        openGraph: {
            title: `${title}${price ? ` — ${price}` : ''}`,
            description,
            type: 'website',
            siteName: 'Mayombe Market',
            ...(image ? { images: [{ url: image, width: 1200, height: 630, alt: title }] } : {}),
        },
        twitter: {
            card: image ? 'summary_large_image' : 'summary',
            title,
            description,
            ...(image ? { images: [image] } : {}),
        },
    }
}

export default function ProductDetailLayout({ children }: { children: React.ReactNode }) {
    return children
}
