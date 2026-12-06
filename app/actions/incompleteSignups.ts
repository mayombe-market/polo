'use server'

import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import {
    listIncompleteSignups,
    sendSignupReminder,
    signupReminderEmail,
    MAX_REMINDERS_PER_ADMIN_CLICK,
    type IncompleteSignup,
    type SignupIntent,
} from '@/lib/incompleteSignups'
import { isBrevoConfigured } from '@/lib/brevo'

/** Admin : inscriptions non terminées + relance par e-mail (une seule fois par compte). */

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

async function requireAdmin(): Promise<{ error: string } | { userId: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return { error: 'Réservé aux administrateurs' }
    return { userId: user.id }
}

export async function adminListIncompleteSignups(): Promise<{ rows: IncompleteSignup[]; emailEnabled: boolean } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    try {
        const rows = await listIncompleteSignups(getServiceClient())
        return { rows, emailEnabled: isBrevoConfigured() }
    } catch (e) {
        return { error: `Lecture impossible : ${String((e as Error).message || e)}` }
    }
}

/** Relance un ou plusieurs comptes choisis par l'admin (comptes déjà relancés ignorés). */
export async function adminSendSignupReminders(userIds: string[]): Promise<{ sent: number; failed: number; errors: string[] } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    const ids = [...new Set((userIds || []).filter(id => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))]
    if (!ids.length) return { error: 'Aucun compte choisi.' }
    if (ids.length > MAX_REMINDERS_PER_ADMIN_CLICK) return { error: `${MAX_REMINDERS_PER_ADMIN_CLICK} relances au maximum à la fois.` }

    const client = getServiceClient()
    let sent = 0
    let failed = 0
    const errors: string[] = []
    for (const id of ids) {
        const r = await sendSignupReminder(client, id, 'admin')
        if (r.ok) sent++
        else { failed++; if (errors.length < 5) errors.push(r.error) }
    }
    return { sent, failed, errors }
}

/** Aperçu de l'e-mail (aucun envoi). */
export async function adminPreviewSignupReminder(intent: SignupIntent): Promise<{ subject: string; html: string } | { error: string }> {
    const auth = await requireAdmin()
    if ('error' in auth) return auth
    return signupReminderEmail(intent === 'vendor' ? 'vendor' : intent === 'buyer' ? 'buyer' : null)
}
