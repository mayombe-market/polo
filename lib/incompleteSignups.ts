import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendBrevoEmail, isBrevoConfigured } from '@/lib/brevo'
import { SITE, button, helpLine, layout } from '@/lib/vendorLifecycleEmails'

/**
 * Inscriptions non terminées : comptes de connexion (auth.users) qui n'ont jamais rempli
 * la dernière page (profil sans prénom ou absent).
 *
 * Relance par e-mail (Brevo) — UNE seule fois par compte. La trace « déjà relancé » est
 * gardée dans `app_metadata.signup_reminder` du compte (non modifiable par l'utilisateur),
 * donc aucune table ni migration SQL n'est nécessaire.
 *
 * Relance automatique : uniquement les comptes RÉCENTS (e-mail confirmé, créés il y a
 * 20 h à 7 jours). Les anciens comptes ne sont jamais relancés automatiquement :
 * l'admin décide depuis /admin/inscriptions.
 */

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** Délai avant la relance automatique (le robot passe chaque matin → relance le lendemain). */
export const AUTO_REMINDER_MIN_AGE_MS = 20 * HOUR
/** Au-delà, plus de relance automatique (décision de l'admin). */
export const AUTO_REMINDER_MAX_AGE_MS = 7 * DAY
/** Garde-fous (offre Brevo gratuite : 300 e-mails / jour ; robot limité à 60 s). */
export const MAX_REMINDERS_PER_RUN = 15
/** Relance manuelle depuis l'admin : nombre de comptes au maximum par clic. */
export const MAX_REMINDERS_PER_ADMIN_CLICK = 20

export type SignupIntent = 'vendor' | 'buyer' | null

export interface SignupReminderMark {
    sent_at: string
    status: 'sent' | 'failed'
    trigger: 'auto' | 'admin'
    error?: string
}

export interface IncompleteSignup {
    id: string
    email: string
    created_at: string
    email_confirmed: boolean
    last_sign_in_at: string | null
    intent: SignupIntent
    reminder: SignupReminderMark | null
}

type AuthUserLite = {
    id: string
    email?: string | null
    created_at: string
    email_confirmed_at?: string | null
    last_sign_in_at?: string | null
    banned_until?: string | null
    user_metadata?: Record<string, unknown> | null
    app_metadata?: Record<string, unknown> | null
}

async function listAllAuthUsers(client: SupabaseClient): Promise<AuthUserLite[]> {
    const out: AuthUserLite[] = []
    for (let page = 1; page <= 20; page++) {
        const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
        if (error) throw new Error(error.message)
        const users = (data?.users || []) as unknown as AuthUserLite[]
        out.push(...users)
        if (users.length < 1000) break
    }
    return out
}

function readIntent(u: AuthUserLite): SignupIntent {
    const v = u.user_metadata?.signup_intent
    return v === 'vendor' || v === 'buyer' ? v : null
}

function readReminder(u: AuthUserLite): SignupReminderMark | null {
    const r = u.app_metadata?.signup_reminder as SignupReminderMark | undefined
    return r && typeof r === 'object' && r.sent_at ? r : null
}

/** Tous les comptes sans profil terminé, du plus récent au plus ancien. */
export async function listIncompleteSignups(client: SupabaseClient): Promise<IncompleteSignup[]> {
    const users = await listAllAuthUsers(client)
    const { data: profiles, error } = await client.from('profiles').select('id, first_name')
    if (error) throw new Error(error.message)
    const complete = new Set(
        (profiles || [])
            .filter((p: { first_name: string | null }) => (p.first_name || '').trim())
            .map((p: { id: string }) => p.id),
    )
    const now = Date.now()
    return users
        .filter(u => !complete.has(u.id))
        .filter(u => (u.email || '').includes('@'))
        .filter(u => !(u.banned_until && new Date(u.banned_until).getTime() > now))
        .map(u => ({
            id: u.id,
            email: String(u.email).trim().toLowerCase(),
            created_at: u.created_at,
            email_confirmed: !!u.email_confirmed_at,
            last_sign_in_at: u.last_sign_in_at ?? null,
            intent: readIntent(u),
            reminder: readReminder(u),
        }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

/** Page où la personne termine son inscription (passe par la connexion si besoin). */
export function finishSignupUrl(intent: SignupIntent): string {
    const next = intent === 'vendor' ? '/complete-profile?role=vendor' : '/complete-profile'
    return `${SITE}/login?next=${encodeURIComponent(next)}`
}

export function signupReminderEmail(intent: SignupIntent): { subject: string; html: string } {
    const vendor = intent === 'vendor'
    const subject = vendor
        ? 'Votre boutique Mayombe Market : il ne reste qu’une étape'
        : 'Votre compte Mayombe Market : il ne reste qu’une étape'
    const intro = vendor
        ? 'Vous avez commencé à ouvrir votre boutique sur Mayombe Market, mais la dernière page n’a pas été remplie. Votre adresse e-mail est déjà confirmée : il ne vous reste qu’une minute.'
        : 'Vous avez créé votre compte sur Mayombe Market, mais la dernière page n’a pas été remplie. Votre adresse e-mail est déjà confirmée : il ne vous reste qu’une minute.'
    const steps = vendor
        ? ['Touchez le bouton ci-dessous', 'Connectez-vous avec votre e-mail et votre mot de passe', 'Indiquez votre prénom, votre téléphone, votre ville et le <b>nom de votre boutique</b>']
        : ['Touchez le bouton ci-dessous', 'Connectez-vous avec votre e-mail et votre mot de passe', 'Indiquez votre prénom, votre téléphone et votre ville']

    const body = `
      <p style="margin:0 0 14px;font-size:15px">Bonjour,</p>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.6">${intro}</p>
      <ol style="margin:0 0 18px;padding-left:20px;font-size:14px;line-height:1.7">
        ${steps.map(s => `<li>${s}</li>`).join('')}
      </ol>
      <div style="text-align:center;margin:22px 0 8px">${button(finishSignupUrl(intent), vendor ? 'Terminer ma boutique' : 'Terminer mon inscription')}</div>
      <p style="margin:14px 0 0;font-size:13px;color:#475569;line-height:1.6">Mot de passe oublié ? Sur la page de connexion, touchez « Mot de passe oublié ? » pour en choisir un nouveau.</p>
      ${helpLine}`

    return {
        subject,
        html: layout({
            badge: 'Mayombe Market',
            title: vendor ? 'Plus qu’une étape pour vendre' : 'Plus qu’une étape',
            body,
            footer: 'Vous recevez cet e-mail une seule fois, car vous avez commencé une inscription sur mayombe-market.com.',
        }),
    }
}

async function markReminder(client: SupabaseClient, userId: string, appMetadata: Record<string, unknown> | null | undefined, mark: SignupReminderMark) {
    const { error } = await client.auth.admin.updateUserById(userId, {
        app_metadata: { ...(appMetadata || {}), signup_reminder: mark },
    })
    if (error) throw new Error(error.message)
}

/**
 * Envoie la relance à un compte (une seule fois). On marque le compte AVANT l'envoi :
 * en cas de souci, on préfère ne pas relancer qu'envoyer deux fois.
 */
export async function sendSignupReminder(
    client: SupabaseClient,
    userId: string,
    trigger: 'auto' | 'admin',
): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!isBrevoConfigured()) return { ok: false, error: 'Envoi d’e-mails non configuré (Brevo).' }

    const { data, error } = await client.auth.admin.getUserById(userId)
    if (error || !data?.user) return { ok: false, error: 'Compte introuvable.' }
    const u = data.user as unknown as AuthUserLite
    const email = (u.email || '').trim()
    if (!email.includes('@')) return { ok: false, error: 'Ce compte n’a pas d’adresse e-mail.' }
    if (!u.email_confirmed_at) return { ok: false, error: 'E-mail non confirmé : pas de relance.' }
    if (readReminder(u)) return { ok: false, error: 'Déjà relancé.' }

    const { data: prof } = await client.from('profiles').select('first_name').eq('id', userId).maybeSingle()
    if ((prof?.first_name || '').trim()) return { ok: false, error: 'Inscription déjà terminée.' }

    const sentAt = new Date().toISOString()
    try {
        await markReminder(client, userId, u.app_metadata, { sent_at: sentAt, status: 'sent', trigger })
    } catch (e) {
        return { ok: false, error: `Impossible de noter la relance : ${String((e as Error).message || e)}` }
    }

    const { subject, html } = signupReminderEmail(readIntent(u))
    const res = await sendBrevoEmail({ to: { email }, subject, html, tags: ['signup_incomplete', trigger] })
    if ('error' in res) {
        await markReminder(client, userId, u.app_metadata, { sent_at: sentAt, status: 'failed', trigger, error: res.error.slice(0, 300) }).catch(() => {})
        return { ok: false, error: res.error }
    }
    return { ok: true }
}

/** Robot du matin : relance les inscriptions récentes non terminées (jamais les anciennes). */
export async function runIncompleteSignupReminders(client: SupabaseClient, now = Date.now()): Promise<{ sent: number; failed: number; skipped?: string }> {
    if (!isBrevoConfigured()) return { sent: 0, failed: 0, skipped: 'brevo_not_configured' }
    const list = await listIncompleteSignups(client)
    const due = list.filter(s => {
        const age = now - new Date(s.created_at).getTime()
        return s.email_confirmed && !s.reminder && age >= AUTO_REMINDER_MIN_AGE_MS && age <= AUTO_REMINDER_MAX_AGE_MS
    }).slice(0, MAX_REMINDERS_PER_RUN)

    let sent = 0
    let failed = 0
    for (const s of due) {
        const r = await sendSignupReminder(client, s.id, 'auto')
        if (r.ok) sent++
        else failed++
    }
    return { sent, failed }
}
