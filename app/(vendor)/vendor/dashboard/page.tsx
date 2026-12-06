import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { unstable_noStore as noStore } from 'next/cache'
import DashboardClient from '@/app/components/DashboardClient'
import { effectiveVendorType, effectiveVendorPages } from '@/lib/featureFlags'
import { NETWORK_TIMEOUT_MS } from '@/lib/networkTimeouts'

export const dynamic = 'force-dynamic'

export default async function VendorDashboard() {
    noStore()
    const cookieStore = await cookies()
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() { return cookieStore.getAll() },
                setAll(cookiesToSet) {
                    try { cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options)) } catch {}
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
    } catch {}
    if (!user) redirect('/')

    const { data: profile } = await supabase.from('profiles').select('*').eq('id', user.id).single()

    if (profile?.role !== 'vendor' && profile?.role !== 'admin') redirect('/')

    // Module désactivé (ex. pâtisserie) : le vendeur a l'espace et les catégories normales.
    if (profile) {
        profile.vendor_type = effectiveVendorType(profile.vendor_type)
        profile.vendor_pages = effectiveVendorPages(profile.vendor_pages)
    }

    // La dernière demande de vérification fait foi : le statut du profil peut rester
    // « unverified » alors qu'une demande est en attente, et le motif d'un refus
    // est enregistré sur la demande (pas sur le profil).
    if (profile && profile.verification_status !== 'verified') {
        const { data: lastVerif } = await supabase
            .from('vendor_verifications')
            .select('status, rejection_reason')
            .eq('vendor_id', user.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        if (lastVerif?.status === 'pending') profile.verification_status = 'pending'
        if (profile.verification_status === 'rejected') profile.rejection_reason = lastVerif?.rejection_reason ?? null
    }

    const { data: products, count } = await supabase
        .from('products')
        .select('*', { count: 'exact' })
        .eq('seller_id', user.id)

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-slate-900">
            <DashboardClient
                products={products}
                profile={profile}
                user={user}
                productCount={count}
            />
        </div>
    )
}