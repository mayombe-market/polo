'use server'

import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { getBrevoDeliveryState, isBrevoConfigured, type BrevoDeliveryState } from '@/lib/brevo'
import {
    VENDOR_SELECT,
    adminNewVendorEmail,
    computeWeeklyAdminStats,
    computeWeeklyVendorStats,
    firstProductEmail,
    getFirstProductDue,
    getWeeklyVendorRecipients,
    runVendorLifecycleEmails,
    sendAndLog,
    sendNewVendorAlert,
    weeklyAdminEmail,
    weeklyVendorEmail,
    type LifecycleRunReport,
    type VendorEmailKind,
    type VendorProfileLite,
} from '@/lib/vendorLifecycleEmails'
import {
    adApprovedVendorEmail,
    adPaidAdminEmail,
    adPendingReminderEmail,
    adRejectedVendorEmail,
    latestCampaignForPreview,
    runAdPendingReminders,
} from '@/lib/adCampaignEmails'

export type NextRunReport = LifecycleRunReport & { adReminders: string[] }

async function getSupabase() {
    const cookieStore = await cookies()
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() { return cookieStore.getAll() },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
                },
            },
        },
    )
}

function getServiceClient() {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function requireAdmin(): Promise<{ error: string } | { userId: string; email: string | null }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const { data: profile } = await supabase.from('profiles').select('role, email').eq('id', user.id).single()
    if (profile?.role !== 'admin') return { error: 'Réservé aux administrateurs' }
    return { userId: user.id, email: (profile.email || user.email || null) as string | null }
}

/**
 * Appelé par la page d'inscription juste après la création d'un compte vendeur :
 * alerte les admins par e-mail (une seule fois par vendeur, vérifié côté serveur).
 */
export async function notifyAdminNewVendorSignup(): Promise<void> {
    try {
        const supabase = await getSupabase()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user || !isBrevoConfigured()) return

        const svc = getServiceClient()
        const { data: vendor } = await svc.from('profiles').select(`${VENDOR_SELECT}, role`).eq('id', user.id).maybeSingle()
        if (!vendor || vendor.role !== 'vendor') return
        const v = vendor as unknown as VendorProfileLite
        // Seulement pour une inscription (ou un passage acheteur → vendeur) récente
        const signedAt = new Date(v.vendor_terms_accepted_at || v.created_at).getTime()
        if (!Number.isFinite(signedAt) || Date.now() - signedAt > 2 * 86_400_000) return

        const r = await sendNewVendorAlert(svc, v, 'signup')
        if (r.failed) console.error('[vendor-emails] alerte nouveau vendeur : échec', r)
    } catch (err) {
        console.error('[vendor-emails] notifyAdminNewVendorSignup:', err)
    }
}

/* ───────────────────────────── Admin : journal ───────────────────────────── */

export interface VendorEmailJournalRow {
    kind: VendorEmailKind
    trigger: string
    email: string
    vendor_name: string | null
    status: 'sent' | 'failed'
    error: string | null
    sent_at: string
    delivery: BrevoDeliveryState | null
}

export interface VendorEmailJournal {
    ready: boolean
    brevoReady: boolean
    rows: VendorEmailJournalRow[]
    totals: Record<VendorEmailKind, number>
}

const EMPTY_TOTALS: Record<VendorEmailKind, number> = {
    admin_new_vendor: 0, first_product: 0, weekly_vendor: 0, weekly_admin: 0,
    ad_paid_admin: 0, ad_pending_reminder: 0, ad_approved: 0, ad_rejected: 0,
}

export async function adminGetVendorEmailJournal(): Promise<VendorEmailJournal | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth

    const svc = getServiceClient()
    const { data, error } = await svc
        .from('vendor_email_log')
        .select('kind, trigger, email, vendor_id, status, error, provider_message_id, sent_at')
        .order('sent_at', { ascending: false })
        .limit(60)
    if (error) return { ready: false, brevoReady: isBrevoConfigured(), rows: [], totals: { ...EMPTY_TOTALS } }

    const rows = (data || []) as {
        kind: VendorEmailKind; trigger: string; email: string; vendor_id: string | null
        status: 'sent' | 'failed'; error: string | null; provider_message_id: string | null; sent_at: string
    }[]

    const vendorIds = [...new Set(rows.map(r => r.vendor_id).filter(Boolean))] as string[]
    const names = new Map<string, string>()
    if (vendorIds.length) {
        const { data: profiles } = await svc.from('profiles').select('id, shop_name, store_name, full_name').in('id', vendorIds)
        for (const p of (profiles || []) as any[]) names.set(p.id, (p.shop_name || p.store_name || p.full_name || '').trim())
    }

    // État Brevo (délivré, ouvert…) pour les 15 envois les plus récents
    const states = await Promise.all(rows.map((r, i) =>
        i < 15 && r.status === 'sent' && r.provider_message_id ? getBrevoDeliveryState(r.provider_message_id) : Promise.resolve(null)))

    const { data: all } = await svc.from('vendor_email_log').select('kind').eq('status', 'sent').neq('trigger', 'preview').limit(5000)
    const totals = { ...EMPTY_TOTALS }
    for (const r of (all || []) as { kind: VendorEmailKind }[]) totals[r.kind] = (totals[r.kind] || 0) + 1

    return {
        ready: true,
        brevoReady: isBrevoConfigured(),
        totals,
        rows: rows.map((r, i) => ({
            kind: r.kind,
            trigger: r.trigger,
            email: r.email,
            vendor_name: r.vendor_id ? names.get(r.vendor_id) || null : null,
            status: r.status,
            error: r.error,
            sent_at: r.sent_at,
            delivery: states[i],
        })),
    }
}

/** Ce que le robot enverrait au prochain passage (aucun envoi, aucune écriture). */
export async function adminPreviewNextRun(): Promise<NextRunReport | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    const tomorrow9h = (() => {
        const d = new Date(Date.now() + 3_600_000) // heure du Congo
        d.setUTCDate(d.getUTCDate() + 1)
        d.setUTCHours(9, 10, 0, 0)
        return d.getTime() - 3_600_000
    })()
    const svc = getServiceClient()
    const [base, ads] = await Promise.all([
        runVendorLifecycleEmails(svc, { dryRun: true, now: tomorrow9h }),
        runAdPendingReminders(svc, { dryRun: true, now: tomorrow9h }),
    ])
    return { ...base, adReminders: ads.planned }
}

/** Envoie à l'admin connecté un exemple de l'e-mail choisi (données réelles, objet préfixé « [Exemple] »). */
export async function adminSendVendorEmailPreview(kind: VendorEmailKind): Promise<{ success: true; to: string } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    if (!auth.email) return { error: 'Votre compte admin n’a pas d’adresse e-mail.' }
    if (!isBrevoConfigured()) return { error: 'Envoi d’e-mails pas encore activé (clé Brevo manquante sur Vercel).' }

    const svc = getServiceClient()
    const now = Date.now()
    let built: { subject: string; html: string } | null = null
    let vendorId: string | null = null

    if (kind === 'admin_new_vendor') {
        const { data } = await svc.from('profiles').select(VENDOR_SELECT).eq('role', 'vendor').order('created_at', { ascending: false }).limit(1)
        const v = (data || [])[0] as VendorProfileLite | undefined
        if (v) { built = adminNewVendorEmail(v); vendorId = v.id }
    } else if (kind === 'first_product') {
        const { due } = await getFirstProductDue(svc, [], now)
        let v: VendorProfileLite | undefined = due[0]?.vendor
        if (!v) {
            const { data } = await svc.from('profiles').select(VENDOR_SELECT).eq('role', 'vendor').eq('verification_status', 'verified').limit(1)
            v = (data || [])[0] as VendorProfileLite | undefined
        }
        if (v) { built = firstProductEmail(v, 1); vendorId = v.id }
    } else if (kind === 'weekly_vendor') {
        const vendors = await getWeeklyVendorRecipients(svc)
        const stats = await computeWeeklyVendorStats(svc, vendors.map(v => v.id), now)
        const best = [...vendors].sort((a, b) =>
            (stats.get(b.id)!.productViews + stats.get(b.id)!.shopViews) - (stats.get(a.id)!.productViews + stats.get(a.id)!.shopViews))[0]
        if (best) { built = weeklyVendorEmail(best, stats.get(best.id)!, now); vendorId = best.id }
    } else if (kind === 'weekly_admin') {
        built = weeklyAdminEmail(await computeWeeklyAdminStats(svc, now), now)
    } else {
        const ad = await latestCampaignForPreview(svc)
        if (ad) {
            vendorId = ad.campaign.seller_id
            if (kind === 'ad_paid_admin') built = adPaidAdminEmail(ad.campaign, ad.vendor)
            else if (kind === 'ad_pending_reminder') built = adPendingReminderEmail([ad], now)
            else if (ad.vendor && kind === 'ad_approved') built = adApprovedVendorEmail(ad.campaign, ad.vendor)
            else if (ad.vendor && kind === 'ad_rejected') {
                built = adRejectedVendorEmail({ ...ad.campaign, reject_reason: ad.campaign.reject_reason || 'Paiement non reçu (exemple)' }, ad.vendor)
            }
        }
    }

    if (!built) return { error: 'Aucune donnée ne permet de construire cet exemple pour le moment.' }

    const r = await sendAndLog(svc, {
        kind,
        vendorId,
        to: auth.email,
        subject: `[Exemple] ${built.subject}`,
        html: built.html,
        trigger: 'preview',
    })
    return r.ok ? { success: true, to: auth.email } : { error: `Échec de l’envoi : ${r.error}` }
}

/* ─────────────── Suivi des e-mails par vendeur (reçu / ouvert / cliqué) ─────────────── */

export type MailState = 'sent' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'spam' | 'delayed' | 'unknown'

export interface VendorMailItem {
    subject: string
    sent_at: string
    state: MailState
    /** true si l'ouverture n'était pas encore suivie lors de l'envoi (avant le 19/12/2026 pour Resend) */
    open_untracked: boolean
}

export interface VendorMailTrackingRow {
    vendor_id: string
    name: string
    email: string
    received: number
    opened: number
    clicked: number
    failed: number
    last_opened_at: string | null
    mails: VendorMailItem[]
}

export interface VendorMailTracking {
    rows: VendorMailTrackingRow[]
    since: string
    partial: boolean
}

/** Suivi des ouvertures activé sur le domaine Resend le 19/12/2026 (10 h 40 UTC environ). */
const RESEND_OPEN_TRACKING_FROM = '2026-12-19T10:40:00Z'
const TRACKING_DAYS = 90

const RESEND_STATE: Record<string, MailState> = {
    sent: 'sent', delivered: 'delivered', delivery_delayed: 'delayed', opened: 'opened', clicked: 'clicked',
    bounced: 'bounced', complained: 'spam', failed: 'bounced',
}

const BREVO_SUBJECT: Partial<Record<VendorEmailKind, string>> = {
    first_product: 'Publiez votre premier produit',
    weekly_vendor: 'Résumé de la semaine',
    ad_pending_reminder: 'Rappel : votre publicité attend',
    ad_approved: 'Votre publicité est validée',
    ad_rejected: 'Votre publicité n’a pas été validée',
}

const RANK_STATE: Record<MailState, number> = {
    unknown: 0, sent: 1, delayed: 1, delivered: 2, opened: 3, clicked: 4, bounced: 0, spam: 0,
}

/** Date Resend « 2026-12-19 10:21:52.703000+00 » → millisecondes (NaN si illisible). */
function resendTime(d: string): number {
    return new Date(String(d).trim().replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')).getTime()
}

/** Liste des e-mails Resend des `days` derniers jours (pages de 100, 10 pages max). */
async function listResendEmails(days: number): Promise<{ list: { to: string[]; subject: string; created_at: string; last_event: string }[]; partial: boolean }> {
    const key = process.env.RESEND_API_KEY
    if (!key) return { list: [], partial: true }
    const limitDate = Date.now() - days * 86_400_000
    const list: { to: string[]; subject: string; created_at: string; last_event: string }[] = []
    let after: string | null = null
    for (let page = 0; page < 10; page++) {
        const url = `https://api.resend.com/emails?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`
        const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store', signal: AbortSignal.timeout(8_000) }).catch(() => null)
        if (!res || !res.ok) return { list, partial: true }
        const body = (await res.json().catch(() => ({}))) as { data?: any[]; has_more?: boolean }
        const data = body.data || []
        for (const e of data) {
            list.push({ to: Array.isArray(e.to) ? e.to : [e.to], subject: String(e.subject || ''), created_at: String(e.created_at || ''), last_event: String(e.last_event || 'sent') })
        }
        const last = data[data.length - 1]
        if (!body.has_more || !last || resendTime(String(last.created_at)) < limitDate) break
        after = last.id
    }
    return { list: list.filter(e => resendTime(e.created_at) >= limitDate), partial: false }
}

const toIso = (d: string) => {
    const t = resendTime(d)
    return Number.isNaN(t) ? d : new Date(t).toISOString()
}

/** Pour chaque vendeur : e-mails reçus, ouverts, cliqués (Resend + Brevo), sur 90 jours. */
export async function adminGetVendorMailTracking(): Promise<VendorMailTracking | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    const svc = getServiceClient()

    const { data: vendors } = await svc
        .from('profiles')
        .select('id, email, first_name, last_name, shop_name, store_name')
        .eq('role', 'vendor')
    const byEmail = new Map<string, VendorMailTrackingRow>()
    const byId = new Map<string, VendorMailTrackingRow>()
    for (const v of (vendors || []) as any[]) {
        const email = String(v.email || '').trim().toLowerCase()
        const name = (v.shop_name || v.store_name || [v.first_name, v.last_name].filter(Boolean).join(' ') || email).trim()
        const row: VendorMailTrackingRow = { vendor_id: v.id, name, email, received: 0, opened: 0, clicked: 0, failed: 0, last_opened_at: null, mails: [] }
        byId.set(v.id, row)
        if (email) byEmail.set(email, row)
    }

    // 1) E-mails Resend (commandes, campagnes…)
    const resend = await listResendEmails(TRACKING_DAYS)
    for (const e of resend.list) {
        for (const to of e.to) {
            const row = byEmail.get(String(to).trim().toLowerCase())
            if (!row) continue
            const sentAt = toIso(e.created_at)
            row.mails.push({
                subject: e.subject.replace(/^\[ESSAI [AB]\]\s*/, ''),
                sent_at: sentAt,
                state: RESEND_STATE[e.last_event] || 'unknown',
                open_untracked: sentAt < RESEND_OPEN_TRACKING_FROM,
            })
        }
    }

    // 2) E-mails Brevo (relances automatiques) — état des 40 plus récents
    const since = new Date(Date.now() - TRACKING_DAYS * 86_400_000).toISOString()
    const { data: logs } = await svc
        .from('vendor_email_log')
        .select('kind, vendor_id, status, provider_message_id, sent_at, trigger')
        .not('vendor_id', 'is', null)
        .neq('trigger', 'preview')
        .gte('sent_at', since)
        .order('sent_at', { ascending: false })
        .limit(40)
    const vendorLogs = ((logs || []) as any[]).filter(l => BREVO_SUBJECT[l.kind as VendorEmailKind] && byId.has(l.vendor_id))
    const states = await Promise.all(vendorLogs.map(l =>
        l.status === 'sent' && l.provider_message_id ? getBrevoDeliveryState(l.provider_message_id) : Promise.resolve('bounced' as BrevoDeliveryState)))
    vendorLogs.forEach((l, i) => {
        const s = states[i]
        byId.get(l.vendor_id)!.mails.push({
            subject: BREVO_SUBJECT[l.kind as VendorEmailKind]!,
            sent_at: l.sent_at,
            state: s === 'blocked' ? 'bounced' : (s as MailState),
            open_untracked: false,
        })
    })

    const rows = [...byId.values()].map(r => {
        r.mails.sort((a, b) => b.sent_at.localeCompare(a.sent_at))
        for (const m of r.mails) {
            if (m.state === 'bounced' || m.state === 'spam') r.failed++
            else if (RANK_STATE[m.state] >= RANK_STATE.delivered) r.received++
            if (RANK_STATE[m.state] >= RANK_STATE.opened) {
                r.opened++
                if (!r.last_opened_at || m.sent_at > r.last_opened_at) r.last_opened_at = m.sent_at
            }
            if (m.state === 'clicked') r.clicked++
        }
        r.mails = r.mails.slice(0, 8)
        return r
    }).filter(r => r.mails.length > 0)
        .sort((a, b) => (b.mails[0]?.sent_at || '').localeCompare(a.mails[0]?.sent_at || ''))

    return { rows, since, partial: resend.partial }
}
