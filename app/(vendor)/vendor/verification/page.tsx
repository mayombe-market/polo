import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import VendorVerificationClient from '@/app/components/VendorVerificationClient'
import { NETWORK_TIMEOUT_MS } from '@/lib/networkTimeouts'

export default async function VendorVerificationPage() {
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

    const { data: profile } = await supabase
        .from('profiles')
        .select('*, verification_status')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'vendor' && profile?.role !== 'admin') redirect('/')

    // Récupérer la dernière vérification (si existe)
    const { data: verification } = await supabase
        .from('vendor_verifications')
        .select('*')
        .eq('vendor_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single()

    // Relance de l'admin déjà faite pour cette demande ? (une seule par demande)
    const reminder = (user.app_metadata as Record<string, unknown> | undefined)?.verification_reminder as
        { verification_id?: string; sent_at?: string } | undefined
    const reminderSentAt = verification && reminder?.verification_id === verification.id ? reminder?.sent_at ?? null : null

    return (
        <div className="min-h-screen bg-white dark:bg-[#0A0A12]">
            <VendorVerificationClient
                user={user}
                profile={profile}
                existingVerification={verification}
                reminderSentAt={reminderSentAt}
            />
        </div>
    )
}
