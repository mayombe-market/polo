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
        return { title: 'Boutique' }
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

    // ⚠️ profiles n'a pas de colonne shop_banner : la demander faisait échouer toute la requête
    // (aperçu WhatsApp = « Boutique » + logo).
    const { data } = await supabase
        .from('profiles')
        .select('store_name, shop_name, first_name, avatar_url, bio, shop_description, cover_url, cover_image, city')
        .eq('id', id)
        .maybeSingle()

    const label =
        data?.shop_name ||
        data?.store_name ||
        data?.first_name ||
        'Boutique'
    const title = sanitizePageTitleSegment(String(label), 60)
    const about = String(data?.shop_description || data?.bio || '').replace(/\s+/g, ' ').trim().slice(0, 160)
    const where = data?.city ? ` à ${String(data.city).trim()}` : ''
    const description = about || `Découvrez les produits de ${title}${where} sur Mayombe Market`
    let rawImage: string | null = data?.cover_url || data?.cover_image || data?.avatar_url || null
    if (!rawImage) {
        // Pas de bannière ni de logo : la photo du dernier produit de la boutique
        const { data: prod } = await supabase
            .from('products')
            .select('img')
            .eq('seller_id', id)
            .not('img', 'is', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        rawImage = (prod?.img as string | undefined)?.trim() || null
    }
    const image = rawImage ? withCloudinaryShareImage(String(rawImage)) : null

    return {
        title,
        description,
        openGraph: {
            title,
            description,
            type: 'website',
            siteName: 'Mayombe Market',
            ...(image ? { images: [{ url: image, width: 1200, height: 630 }] } : {}),
        },
        twitter: {
            card: image ? 'summary_large_image' : 'summary',
            title,
            description,
            ...(image ? { images: [image] } : {}),
        },
    }
}

export default function StoreLayout({ children }: { children: React.ReactNode }) {
    return children
}
