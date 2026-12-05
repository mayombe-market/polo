'use server'

import { createHash } from 'crypto'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies, headers } from 'next/headers'
import { after } from 'next/server'
import { escapeHtml } from '@/lib/escapeHtml'
import { isBrevoConfigured, sendBrevoEmail } from '@/lib/brevo'
import { SITE, adminFooter, button, getAdminRecipients, infoRow, layout } from '@/lib/vendorLifecycleEmails'

/**
 * « Signaler un problème / Donner votre avis » : tout visiteur peut écrire à l'équipe.
 * Enregistré dans `site_reports` (service_role) + e-mail aux admins (Brevo).
 */

export type SiteReportKind = 'site' | 'produit' | 'suggestion' | 'autre'

const KIND_LABEL: Record<SiteReportKind, string> = {
    site: 'Problème sur le site',
    produit: 'Problème avec un produit ou un vendeur',
    suggestion: 'Suggestion',
    autre: 'Autre',
}

const MAX_PER_HOUR = 5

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

function getServiceClient() {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function cleanText(v: unknown, max: number): string {
    return typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : ''
}

/** Lien interne uniquement (chemin du site), jamais une adresse extérieure. */
function cleanPagePath(v: unknown): string | null {
    const s = cleanText(v, 500)
    return s.startsWith('/') && !s.startsWith('//') ? s : null
}

export async function submitSiteReport(input: {
    kind: string
    message: string
    contact?: string
    pagePath?: string
    productId?: string
    /** Champ piège invisible : rempli = robot */
    website?: string
}): Promise<{ success: true } | { error: string }> {
    if (cleanText(input.website, 200)) return { success: true } // robot : on ne dit rien

    const kind = (['site', 'produit', 'suggestion', 'autre'] as const).includes(input.kind as SiteReportKind)
        ? (input.kind as SiteReportKind)
        : 'autre'
    const message = cleanText(input.message, 2000)
    if (message.length < 3) return { error: 'Écrivez votre message (au moins quelques mots).' }
    const contact = cleanText(input.contact, 120) || null
    const pagePath = cleanPagePath(input.pagePath)
    const productId = input.productId && UUID_RE.test(input.productId) ? input.productId : null

    const h = await headers()
    const ip = (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || 'inconnu'
    const ipHash = createHash('sha256').update(`${ip}|${process.env.CRON_SECRET || 'mayombe'}`).digest('hex').slice(0, 32)
    const userAgent = cleanText(h.get('user-agent'), 300) || null

    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    const svc = getServiceClient()

    // Limite : 5 messages par heure et par connexion
    const since = new Date(Date.now() - 3600_000).toISOString()
    const { count, error: countErr } = await svc
        .from('site_reports')
        .select('id', { count: 'exact', head: true })
        .eq('ip_hash', ipHash)
        .gte('created_at', since)
    if (!countErr && (count ?? 0) >= MAX_PER_HOUR) {
        return { error: 'Vous avez déjà envoyé plusieurs messages. Réessayez dans une heure.' }
    }

    const { data: row, error } = await svc
        .from('site_reports')
        .insert({
            kind,
            message,
            contact,
            page_url: pagePath,
            product_id: productId,
            user_id: user?.id ?? null,
            ip_hash: ipHash,
            user_agent: userAgent,
        })
        .select('id')
        .single()

    // Table absente (SQL pas encore appliqué) : on envoie quand même l'e-mail
    const stored = !error
    if (error) console.error('[siteReports] insert:', error.message)
    if (!stored && !isBrevoConfigured()) {
        return { error: 'Envoi impossible pour le moment. Réessayez plus tard.' }
    }

    after(async () => {
        try {
            if (!isBrevoConfigured()) return
            let who = user?.email || null
            let productName: string | null = null
            if (user?.id) {
                const { data: p } = await svc.from('profiles').select('first_name, last_name, role').eq('id', user.id).maybeSingle()
                if (p) who = `${[p.first_name, p.last_name].filter(Boolean).join(' ')} (${p.role || 'compte'}) — ${user.email || ''}`
            }
            if (productId) {
                const { data: pr } = await svc.from('products').select('name').eq('id', productId).maybeSingle()
                productName = pr?.name ?? null
            }
            const body = `
                <p style="margin:0 0 14px;font-size:15px;line-height:1.6;white-space:pre-line">${escapeHtml(message)}</p>
                <table style="width:100%;border-collapse:collapse;margin:0 0 16px">
                    ${infoRow('Sujet', escapeHtml(KIND_LABEL[kind]))}
                    ${infoRow('Contact', escapeHtml(contact || 'Non indiqué'))}
                    ${infoRow('Compte', escapeHtml(who || 'Visiteur non connecté'))}
                    ${pagePath ? infoRow('Page', `<a href="${SITE}${escapeHtml(pagePath)}" style="color:#0369a1">${escapeHtml(pagePath)}</a>`) : ''}
                    ${productName ? infoRow('Produit', escapeHtml(productName)) : ''}
                </table>
                <div style="text-align:center">${button(`${SITE}/admin/signalements`, 'Voir tous les signalements')}</div>`
            const html = layout({ badge: 'Mayombe Market · Admin', title: `Nouveau signalement : ${KIND_LABEL[kind]}`, body, footer: adminFooter })
            const subject = `Signalement — ${KIND_LABEL[kind]}`
            for (const email of await getAdminRecipients(svc)) {
                await sendBrevoEmail({ to: { email }, subject, html, tags: ['site_report'] })
            }
            if (row?.id) console.info('[siteReports] e-mail envoyé pour', row.id)
        } catch (err) {
            console.error('[siteReports] e-mail admin:', err)
        }
    })

    return { success: true }
}

/* ─────────────────────────────── Admin ─────────────────────────────── */

async function requireAdmin(): Promise<{ error: string } | { userId: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return { error: 'Réservé aux administrateurs' }
    return { userId: user.id }
}

export interface SiteReportRow {
    id: string
    created_at: string
    kind: SiteReportKind
    kindLabel: string
    message: string
    contact: string | null
    page_url: string | null
    product_id: string | null
    product_name: string | null
    user_label: string | null
    status: 'nouveau' | 'traite'
    handled_at: string | null
}

export async function adminListSiteReports(): Promise<{ rows: SiteReportRow[]; tableMissing?: boolean } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    const svc = getServiceClient()
    const { data, error } = await svc
        .from('site_reports')
        .select('id, created_at, kind, message, contact, page_url, product_id, user_id, status, handled_at, products(name)')
        .order('created_at', { ascending: false })
        .limit(200)
    if (error) {
        if (/site_reports|schema cache|does not exist/i.test(error.message)) return { rows: [], tableMissing: true }
        return { error: error.message }
    }
    const userIds = [...new Set((data || []).map(r => r.user_id).filter(Boolean))] as string[]
    const names = new Map<string, string>()
    if (userIds.length) {
        const { data: profs } = await svc.from('profiles').select('id, first_name, last_name, email').in('id', userIds)
        for (const p of profs || []) {
            names.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || 'Compte')
        }
    }
    return {
        rows: (data || []).map(r => ({
            id: r.id,
            created_at: r.created_at,
            kind: r.kind as SiteReportKind,
            kindLabel: KIND_LABEL[r.kind as SiteReportKind] ?? r.kind,
            message: r.message,
            contact: r.contact,
            page_url: r.page_url,
            product_id: r.product_id,
            product_name: ((r as { products?: { name?: string } | null }).products?.name) ?? null,
            user_label: r.user_id ? names.get(r.user_id) ?? 'Compte' : null,
            status: r.status as 'nouveau' | 'traite',
            handled_at: r.handled_at,
        })),
    }
}

export async function adminSetSiteReportStatus(id: string, status: 'nouveau' | 'traite'): Promise<{ success: true } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    if (!UUID_RE.test(id)) return { error: 'Identifiant invalide' }
    const { error } = await getServiceClient()
        .from('site_reports')
        .update(
            status === 'traite'
                ? { status, handled_at: new Date().toISOString(), handled_by: auth.userId }
                : { status, handled_at: null, handled_by: null },
        )
        .eq('id', id)
    return error ? { error: error.message } : { success: true }
}
