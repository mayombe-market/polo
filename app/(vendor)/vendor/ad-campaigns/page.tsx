import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { effectiveVendorType } from '@/lib/featureFlags'
import { redirect } from 'next/navigation'
import { listMyVendorAdCampaigns } from '@/app/actions/vendorAdCampaigns'
import VendorAdCampaignsClient from './VendorAdCampaignsClient'
import { NETWORK_TIMEOUT_MS } from '@/lib/networkTimeouts'

export default async function VendorAdCampaignsPage() {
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
                        cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
                    } catch {}
                },
            },
        }
    )

    let user = null
    try {
        const { data } = await Promise.race([
            supabase.auth.getUser(),
            new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('Auth timeout')), NETWORK_TIMEOUT_MS),
            ),
        ])
        user = data?.user ?? null
    } catch {
        redirect('/')
    }
    if (!user) redirect('/')

    const { data: profile } = await supabase.from('profiles').select('role, vendor_type').eq('id', user.id).single()
    if (profile?.role !== 'vendor') redirect('/')

    const { campaigns } = await listMyVendorAdCampaigns()

    // Produits du vendeur : pour lancer une pub sur un produit déjà en ligne
    const { data: myProducts } = await supabase
        .from('products')
        .select('id, name, img, images_gallery')
        .eq('seller_id', user.id)
        .order('created_at', { ascending: false })
        .limit(60)

    return (
        <VendorAdCampaignsClient
            initialCampaigns={campaigns}
            vendorType={effectiveVendorType(profile?.vendor_type)}
            vendorId={user.id}
            products={(myProducts || []).map(p => ({
                id: p.id as string,
                name: (p.name as string) || 'Produit',
                images: [p.img, ...((p.images_gallery as string[] | null) || [])].filter(Boolean) as string[],
            }))}
        />
    )
}
