'use server'

import { createHash } from 'crypto'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'

/**
 * Traqueur de partages (tables share_refs / share_events — supabase-migration-partages.sql).
 * - Chaque personne a un code de partage stable (10 caractères hexadécimaux).
 * - Lien partagé : https://www.mayombe-market.com/…?ref=CODE&via=whatsapp
 * - On note : les clics sur « Partager » (share_click) et les visites arrivées par un lien partagé (visit).
 * Si la table n'existe pas encore (SQL non appliqué), tout échoue en silence : le partage marche quand même.
 */

const CODE_RE = /^[a-f0-9]{10}$/
const CHANNELS = ['whatsapp', 'facebook', 'copy', 'native', 'other'] as const
type Channel = (typeof CHANNELS)[number]

/** Code de partage stable pour un utilisateur (id) ou un e-mail. Même calcul que les scripts d'envoi. */
function shareCodeFor(key: string): string {
    return createHash('sha256').update(`mayombe-partage:${key.trim().toLowerCase()}`).digest('hex').slice(0, 10)
}

function getServiceClient() {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function getSupabase() {
    const cookieStore = await cookies()
    return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        cookies: {
            getAll() { return cookieStore.getAll() },
            setAll(cookiesToSet) {
                cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
            },
        },
    })
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '')
const cleanChannel = (v: unknown): Channel => (CHANNELS as readonly string[]).includes(String(v)) ? (v as Channel) : 'other'
const cleanPath = (v: unknown) => {
    const s = clean(v, 300)
    return s.startsWith('/') && !s.startsWith('//') ? s : null
}

/** Code de partage de la personne connectée (créé au besoin), ou null si personne n'est connecté. */
export async function getMyShareCode(): Promise<string | null> {
    try {
        const supabase = await getSupabase()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return null
        const svc = getServiceClient()
        const { data: p } = await svc.from('profiles').select('first_name, last_name, shop_name, store_name, email').eq('id', user.id).maybeSingle()
        const label = (p?.shop_name || p?.store_name || [p?.first_name, p?.last_name].filter(Boolean).join(' ') || '').trim() || null
        const code = shareCodeFor(user.id)
        const { error } = await svc.from('share_refs').upsert(
            { code, label, email: (p?.email || user.email || null), user_id: user.id },
            { onConflict: 'code', ignoreDuplicates: true },
        )
        return error ? null : code
    } catch {
        return null
    }
}

/** Clic sur un bouton « Partager » (code null = visiteur non identifié). */
export async function recordShareClick(input: { code?: string | null; channel: string; page?: string; sessionId?: string }): Promise<void> {
    try {
        const code = input.code && CODE_RE.test(input.code) ? input.code : null
        await getServiceClient().from('share_events').insert({
            code,
            event: 'share_click',
            channel: cleanChannel(input.channel),
            page: cleanPath(input.page),
            session_id: clean(input.sessionId, 80) || null,
        })
    } catch { /* table absente : on ignore */ }
}

/** Visite arrivée par un lien partagé (?ref=CODE). Une seule fois par session et par code. */
export async function recordShareVisit(input: { ref: string; via?: string; page?: string; sessionId?: string }): Promise<void> {
    try {
        if (!CODE_RE.test(input.ref || '')) return
        const svc = getServiceClient()
        // Code inconnu : on ignore (évite de remplir la table avec des codes inventés)
        const { data: ref } = await svc.from('share_refs').select('code').eq('code', input.ref).maybeSingle()
        if (!ref) return
        const sessionId = clean(input.sessionId, 80) || null
        // La personne qui a partagé et qui rouvre son propre lien ne compte pas
        if (sessionId) {
            const { count } = await svc.from('share_events').select('id', { count: 'exact', head: true })
                .eq('code', input.ref).eq('event', 'share_click').eq('session_id', sessionId)
            if ((count ?? 0) > 0) return
        }
        await svc.from('share_events').insert({
            code: input.ref,
            event: 'visit',
            channel: cleanChannel(input.via),
            page: cleanPath(input.page),
            session_id: sessionId,
        })
    } catch { /* doublon ou table absente : on ignore */ }
}

/* ───────────────────────────── Admin ───────────────────────────── */

export interface SharerRow {
    code: string
    label: string
    email: string | null
    shares: number
    visits: number
    channels: Partial<Record<Channel, number>>
    last_at: string | null
}

export interface ShareStats {
    ready: boolean
    sharers: SharerRow[]
    totals: { shares: number; anonymousShares: number; visits: number; sharers: number }
    days: number
}

async function requireAdmin(): Promise<boolean> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return false
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    return profile?.role === 'admin'
}

export async function adminGetShareStats(days = 90): Promise<ShareStats | { error: string }> {
    if (!(await requireAdmin())) return { error: 'Réservé aux administrateurs' }
    const svc = getServiceClient()
    const since = new Date(Date.now() - days * 86_400_000).toISOString()
    const { data: events, error } = await svc
        .from('share_events')
        .select('code, event, channel, created_at')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(10000)
    if (error) return { ready: false, sharers: [], totals: { shares: 0, anonymousShares: 0, visits: 0, sharers: 0 }, days }

    const rows = (events || []) as { code: string | null; event: 'share_click' | 'visit'; channel: Channel | null; created_at: string }[]
    const codes = [...new Set(rows.map(r => r.code).filter(Boolean))] as string[]
    const refs = new Map<string, { label: string | null; email: string | null }>()
    if (codes.length) {
        const { data } = await svc.from('share_refs').select('code, label, email').in('code', codes)
        for (const r of (data || []) as { code: string; label: string | null; email: string | null }[]) refs.set(r.code, r)
    }

    const by = new Map<string, SharerRow>()
    let anonymousShares = 0
    for (const e of rows) {
        if (!e.code) { if (e.event === 'share_click') anonymousShares++; continue }
        let s = by.get(e.code)
        if (!s) {
            const ref = refs.get(e.code)
            s = { code: e.code, label: ref?.label || ref?.email || 'Client', email: ref?.email || null, shares: 0, visits: 0, channels: {}, last_at: null }
            by.set(e.code, s)
        }
        if (e.event === 'share_click') {
            s.shares++
            const ch = e.channel || 'other'
            s.channels[ch] = (s.channels[ch] || 0) + 1
        } else s.visits++
        if (!s.last_at || e.created_at > s.last_at) s.last_at = e.created_at
    }
    const sharers = [...by.values()].sort((a, b) => b.visits - a.visits || b.shares - a.shares)
    return {
        ready: true,
        sharers,
        totals: {
            shares: rows.filter(r => r.event === 'share_click').length,
            anonymousShares,
            visits: rows.filter(r => r.event === 'visit').length,
            sharers: sharers.filter(s => s.shares > 0).length,
        },
        days,
    }
}
