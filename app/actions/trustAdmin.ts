'use server'

import { after } from 'next/server'
import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { createNotification } from './notifications'
import { isBrevoConfigured, sendBrevoEmail } from '@/lib/brevo'
import { metBadgeGrantedEmail } from '@/lib/trustEmails'
import { MEET_MODE_LABEL, normalizeTrustStats, type TrustStats } from '@/lib/trustBadges'

/**
 * Admin — Mayombe Confiance : demandes de rencontre et badge « Rencontré par Mayombe ».
 * Statuts : pending (demandée) → scheduled (rencontre acceptée) → approved (faite : badge donné)
 *           ou refused (motif obligatoire). Chaque action est tracée dans trust_audit_log.
 */

function svc() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
    )
}

async function requireAdmin(): Promise<{ error: string } | { userId: string }> {
    const cookieStore = await cookies()
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
    )
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const { data: profile } = await svc().from('profiles').select('role').eq('id', user.id).maybeSingle()
    if (profile?.role !== 'admin') return { error: 'Réservé aux administrateurs' }
    return { userId: user.id }
}

export type AdminTrustRequest = {
    id: string
    created_at: string
    seller_id: string
    mode: 'in_person' | 'video'
    status: 'pending' | 'scheduled' | 'approved' | 'refused' | 'cancelled'
    vendor_note: string | null
    scheduled_at: string | null
    admin_note: string | null
    handled_at: string | null
    shop: string
    city: string | null
    phone: string | null
    whatsapp: string | null
    vendor_since: string | null
    verified: boolean
    stats: TrustStats
}

export type AdminMetBadge = { id: string; seller_id: string; shop: string; method: 'in_person' | 'video' | null; granted_at: string }
export type AdminTrustLog = { id: string; created_at: string; action: string; shop: string; reason: string | null }

type SellerRow = { id: string; shop_name: string | null; store_name: string | null; full_name: string | null; city: string | null; phone: string | null; whatsapp_number: string | null; created_at: string | null; verification_status: string | null; email?: string | null; first_name?: string | null }

const shopOf = (p?: SellerRow | null) => p?.shop_name || p?.store_name || p?.full_name || 'Vendeur'

export async function adminListTrust(): Promise<{ requests: AdminTrustRequest[]; badges: AdminMetBadge[]; log: AdminTrustLog[] } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    const db = svc()
    const [{ data: reqs, error }, { data: badges }, { data: log }] = await Promise.all([
        db.from('vendor_trust_requests')
            .select('id, created_at, seller_id, mode, status, vendor_note, scheduled_at, admin_note, handled_at')
            .order('created_at', { ascending: false })
            .limit(200),
        db.from('vendor_trust_badges').select('id, seller_id, method, granted_at').eq('badge', 'met').is('revoked_at', null).order('granted_at', { ascending: false }),
        db.from('trust_audit_log').select('id, created_at, action, seller_id, reason').order('created_at', { ascending: false }).limit(30),
    ])
    if (error) return { error: 'Impossible de charger les demandes.' }

    const ids = [...new Set([...(reqs || []).map(r => r.seller_id), ...(badges || []).map(b => b.seller_id), ...(log || []).map(l => l.seller_id).filter(Boolean)])] as string[]
    const [{ data: sellers }, { data: statsRows }] = ids.length
        ? await Promise.all([
            db.from('profiles').select('id, shop_name, store_name, full_name, city, phone, whatsapp_number, created_at, verification_status').in('id', ids),
            db.rpc('get_vendor_trust_stats', { p_seller_ids: ids }),
        ])
        : [{ data: [] }, { data: [] }]
    const byId = new Map(((sellers || []) as SellerRow[]).map(p => [p.id, p]))
    const statsById = new Map(((statsRows || []) as ({ seller_id: string } & Partial<Record<keyof TrustStats, unknown>>)[]).map(r => [r.seller_id, normalizeTrustStats(r)]))

    return {
        requests: (reqs || []).map(r => {
            const p = byId.get(r.seller_id)
            return {
                ...(r as Omit<AdminTrustRequest, 'shop' | 'city' | 'phone' | 'whatsapp' | 'vendor_since' | 'verified' | 'stats'>),
                shop: shopOf(p),
                city: p?.city ?? null,
                phone: p?.phone ?? null,
                whatsapp: p?.whatsapp_number ?? null,
                vendor_since: p?.created_at ?? null,
                verified: p?.verification_status === 'verified',
                stats: statsById.get(r.seller_id) ?? normalizeTrustStats(null),
            }
        }),
        badges: (badges || []).map(b => ({ ...(b as Omit<AdminMetBadge, 'shop'>), shop: shopOf(byId.get(b.seller_id)) })),
        log: (log || []).map(l => ({ id: l.id, created_at: l.created_at, action: l.action, reason: l.reason, shop: shopOf(byId.get(l.seller_id)) })),
    }
}

type Decision = 'scheduled' | 'approved' | 'refused'

/** Change le statut d'une demande. « approved » = rencontre faite : badge donné + félicitations. */
export async function adminSetTrustRequestStatus(input: {
    requestId: string
    status: Decision
    note?: string
    scheduledAt?: string | null
}): Promise<{ success: true; emailSent?: boolean } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    if (!['scheduled', 'approved', 'refused'].includes(input.status)) return { error: 'Statut inconnu' }
    const note = String(input.note || '').trim().slice(0, 1000) || null
    if (input.status === 'refused' && (!note || note.length < 3)) return { error: 'Écrivez le motif du refus (il est envoyé au vendeur).' }
    let scheduledAt: string | null = null
    if (input.scheduledAt) {
        const t = Date.parse(input.scheduledAt)
        if (!Number.isFinite(t)) return { error: 'Date du rendez-vous invalide' }
        scheduledAt = new Date(t).toISOString()
    }

    const db = svc()
    const { data: req } = await db
        .from('vendor_trust_requests')
        .select('id, seller_id, mode, status')
        .eq('id', input.requestId)
        .maybeSingle()
    if (!req) return { error: 'Demande introuvable' }
    if (req.status !== 'pending' && req.status !== 'scheduled') return { error: 'Cette demande est déjà traitée.' }

    const now = new Date().toISOString()

    // Rencontre faite : le badge d'abord (index unique = pas de doublon)
    if (input.status === 'approved') {
        const { error: badgeError } = await db.from('vendor_trust_badges').insert({
            seller_id: req.seller_id, badge: 'met', method: req.mode, request_id: req.id, granted_by: auth.userId, note,
        })
        if (badgeError && badgeError.code !== '23505') return { error: 'Impossible de donner le badge. Réessayez.' }
    }

    const { data: updated, error } = await db
        .from('vendor_trust_requests')
        .update({
            status: input.status,
            admin_note: note,
            ...(input.status === 'scheduled' ? { scheduled_at: scheduledAt } : {}),
            handled_by: auth.userId,
            handled_at: now,
        })
        .eq('id', req.id)
        .in('status', ['pending', 'scheduled'])
        .select('id')
    if (error || !updated?.length) return { error: 'Impossible de mettre à jour la demande. Réessayez.' }

    const action = input.status === 'approved' ? 'met_badge_granted' : input.status === 'scheduled' ? 'meeting_scheduled' : 'meeting_refused'
    await db.from('trust_audit_log').insert({
        actor_id: auth.userId, action, seller_id: req.seller_id, target_type: 'vendor_trust_request', target_id: req.id,
        reason: note, details: { mode: req.mode, scheduled_at: scheduledAt },
    })

    const link = '/vendor/dashboard?tab=reputation'
    const mode = MEET_MODE_LABEL[req.mode as 'in_person' | 'video']
    if (input.status === 'scheduled') {
        await createNotification(req.seller_id, 'trust_meeting_scheduled', 'Rencontre acceptée',
            scheduledAt
                ? `L’équipe Mayombe a accepté votre rencontre ${mode} : rendez-vous le ${new Date(scheduledAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Brazzaville' })}.`
                : `L’équipe Mayombe a accepté votre rencontre ${mode} et vous appelle pour fixer le jour.`,
            link, `${req.id}:scheduled`).catch(() => {})
        return { success: true }
    }
    if (input.status === 'refused') {
        await createNotification(req.seller_id, 'trust_meeting_refused', 'Rencontre non validée',
            `Votre demande de rencontre n’a pas été validée : ${note}`, link, `${req.id}:refused`).catch(() => {})
        return { success: true }
    }

    // approved : félicitations (notification + e-mail avec le badge)
    await createNotification(req.seller_id, 'trust_badge_granted', 'Félicitations : nouveau badge !',
        'Vous avez le badge « Rencontré par Mayombe ». Il s’affiche sur votre boutique et vos produits.', link, `${req.id}:granted`).catch(() => {})

    let emailSent = false
    if (isBrevoConfigured()) {
        const { data: p } = await db.from('profiles').select('email, first_name, shop_name, store_name, full_name').eq('id', req.seller_id).maybeSingle()
        if (p?.email) {
            const { subject, html } = metBadgeGrantedEmail({
                firstName: p.first_name || p.full_name?.split(' ')[0] || 'cher vendeur',
                shopName: p.shop_name || p.store_name || p.full_name || 'votre boutique',
                mode: req.mode as 'in_person' | 'video',
            })
            const res = await sendBrevoEmail({ to: { email: p.email, name: p.first_name || undefined }, subject, html, tags: ['trust_badge_granted'] })
            emailSent = 'messageId' in res
            after(async () => {
                await db.from('trust_audit_log').insert({
                    actor_id: auth.userId, action: emailSent ? 'congrats_email_sent' : 'congrats_email_failed',
                    seller_id: req.seller_id, target_type: 'vendor_trust_request', target_id: req.id, reason: null, details: {},
                })
            })
        }
    }
    return { success: true, emailSent }
}

/** Retirer le badge (motif obligatoire, tracé). */
export async function adminRevokeMetBadge(badgeId: string, reason: string): Promise<{ success: true } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    const why = String(reason || '').trim().slice(0, 1000)
    if (why.length < 3) return { error: 'Écrivez le motif du retrait.' }
    const db = svc()
    const { data, error } = await db
        .from('vendor_trust_badges')
        .update({ revoked_at: new Date().toISOString(), revoked_by: auth.userId, revoke_reason: why })
        .eq('id', badgeId)
        .is('revoked_at', null)
        .select('id, seller_id')
    if (error || !data?.length) return { error: 'Badge introuvable ou déjà retiré.' }
    await db.from('trust_audit_log').insert({
        actor_id: auth.userId, action: 'met_badge_revoked', seller_id: data[0].seller_id, target_type: 'vendor_trust_badge', target_id: badgeId, reason: why, details: {},
    })
    await createNotification(data[0].seller_id, 'trust_badge_revoked', 'Badge retiré',
        `Le badge « Rencontré par Mayombe » a été retiré : ${why}`, '/vendor/dashboard?tab=reputation', `${badgeId}:revoked`).catch(() => {})
    return { success: true }
}
