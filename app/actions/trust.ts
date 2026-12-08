'use server'

import { after } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { createNotification } from './notifications'
import { meetEligibility, normalizeTrustStats, TRUST_THRESHOLDS, type MeetEligibility, type TrustStats } from '@/lib/trustBadges'

/**
 * Mayombe Confiance — actions du vendeur.
 * Les badges automatiques sont calculés en base (get_vendor_trust_stats) : le vendeur ne peut
 * rien modifier. Il peut seulement demander une rencontre, que l'admin valide ou refuse.
 */

function svc() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
    )
}

async function currentUserId(): Promise<string | null> {
    const cookieStore = await cookies()
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
    )
    const { data: { user } } = await supabase.auth.getUser()
    return user?.id ?? null
}

export type MeetRequest = {
    id: string
    created_at: string
    mode: 'in_person' | 'video'
    status: 'pending' | 'scheduled' | 'approved' | 'refused' | 'cancelled'
    scheduled_at: string | null
    admin_note: string | null
    handled_at: string | null
}

export type TrustOverview = {
    verified: boolean
    verificationStatus: string | null
    stats: TrustStats
    /** Demande de rencontre possible ? (10 ventes réussies + 1 mois) */
    meet: MeetEligibility
    /** Demande en cours (en attente / rendez-vous fixé), sinon la dernière traitée. */
    request: MeetRequest | null
}

export async function getMyTrustOverview(): Promise<TrustOverview | { error: string }> {
    const uid = await currentUserId()
    if (!uid) return { error: 'Non connecté' }
    const db = svc()
    const [{ data: profile }, { data: statsRows }, { data: requests }] = await Promise.all([
        db.from('profiles').select('role, verification_status, created_at').eq('id', uid).maybeSingle(),
        db.rpc('get_vendor_trust_stats', { p_seller_ids: [uid] }),
        db.from('vendor_trust_requests')
            .select('id, created_at, mode, status, scheduled_at, admin_note, handled_at')
            .eq('seller_id', uid)
            .order('created_at', { ascending: false })
            .limit(5),
    ])
    if (!profile || (profile.role !== 'vendor' && profile.role !== 'admin')) return { error: 'Réservé aux vendeurs' }
    const list = (requests || []) as MeetRequest[]
    const open = list.find(r => r.status === 'pending' || r.status === 'scheduled')
    const stats = normalizeTrustStats(Array.isArray(statsRows) ? statsRows[0] : null)
    return {
        verified: profile.verification_status === 'verified',
        verificationStatus: profile.verification_status ?? null,
        stats,
        meet: meetEligibility({ completedSales: stats.completed_sales, accountCreatedAt: profile.created_at }),
        request: open ?? list[0] ?? null,
    }
}

export async function requestMeeting(input: { mode: 'in_person' | 'video'; note?: string }): Promise<{ success: true } | { error: string }> {
    const uid = await currentUserId()
    if (!uid) return { error: 'Non connecté' }
    if (input.mode !== 'in_person' && input.mode !== 'video') return { error: 'Choisissez en personne ou en vidéo.' }
    const note = String(input.note || '').trim().slice(0, 500) || null

    const db = svc()
    const { data: profile } = await db
        .from('profiles')
        .select('role, shop_name, store_name, full_name, city, created_at')
        .eq('id', uid)
        .maybeSingle()
    if (profile?.role !== 'vendor') return { error: 'Réservé aux vendeurs' }

    // Règle : 10 ventes réussies ET 1 mois d'ancienneté (vérifié côté serveur)
    const { data: statsRows } = await db.rpc('get_vendor_trust_stats', { p_seller_ids: [uid] })
    const stats = normalizeTrustStats(Array.isArray(statsRows) ? statsRows[0] : null)
    const elig = meetEligibility({ completedSales: stats.completed_sales, accountCreatedAt: profile.created_at })
    if (!elig.eligible) {
        return { error: `La rencontre se demande après ${TRUST_THRESHOLDS.meetMinSales} ventes réussies et 1 mois sur Mayombe Market.` }
    }

    const { data: active } = await db
        .from('vendor_trust_badges')
        .select('id')
        .eq('seller_id', uid)
        .eq('badge', 'met')
        .is('revoked_at', null)
        .maybeSingle()
    if (active) return { error: 'Vous avez déjà le badge « Rencontré par Mayombe ».' }

    const { error } = await db.from('vendor_trust_requests').insert({ seller_id: uid, mode: input.mode, status: 'pending', vendor_note: note })
    if (error) {
        if (error.code === '23505') return { error: 'Vous avez déjà une demande en cours. L’équipe va vous contacter.' }
        return { error: 'Impossible d’envoyer la demande. Réessayez.' }
    }

    const shop = profile.shop_name || profile.store_name || profile.full_name || 'Un vendeur'
    const { data: admins } = await db.from('profiles').select('id').eq('role', 'admin')
    after(async () => {
        await Promise.all((admins || []).map(a => createNotification(
            a.id,
            'trust_meeting_request',
            'Demande de rencontre vendeur',
            `${shop}${profile.city ? ` (${profile.city})` : ''} demande une rencontre ${input.mode === 'video' ? 'en appel vidéo' : 'en personne'}.`,
            '/admin/confiance'
        ).catch(() => {})))
    })
    return { success: true }
}

export async function cancelMeetingRequest(requestId: string): Promise<{ success: true } | { error: string }> {
    const uid = await currentUserId()
    if (!uid) return { error: 'Non connecté' }
    const { data, error } = await svc()
        .from('vendor_trust_requests')
        .update({ status: 'cancelled' })
        .eq('id', requestId)
        .eq('seller_id', uid)
        .eq('status', 'pending')
        .select('id')
    if (error) return { error: 'Impossible d’annuler. Réessayez.' }
    if (!data || data.length === 0) return { error: 'Cette demande ne peut plus être annulée (rendez-vous déjà fixé).' }
    return { success: true }
}
