'use server'

import { after } from 'next/server'

import { assertAdminCanActOnVendorCity } from '@/lib/adminZoneServer'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { trackBehaviorEvent } from './behaviorAnalytics'
import { createNotification } from '@/app/actions/notifications'
import {
    AUTO_REMINDER_DAYS,
    getReminderHistory,
    getWaitingVendors,
    sendVerificationReminder,
    type ReminderRow,
} from '@/lib/verificationReminders'
import { getBrevoDeliveryState, isBrevoConfigured, sendBrevoEmail, type BrevoDeliveryState } from '@/lib/brevo'
import { SITE, button, layout } from '@/lib/vendorLifecycleEmails'
import { escapeHtml } from '@/lib/escapeHtml'
import { effectiveVendorType } from '@/lib/featureFlags'
import { VendorVerificationSubmitSchema } from '@/lib/vendorVerificationSchema'
import {
    sendVendorApprovedEmail,
    sendVendorRejectedEmail,
    sendAdminNewVerificationEmail,
} from '@/app/actions/emails'

async function getSupabase() {
    const cookieStore = await cookies()
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() { return cookieStore.getAll() },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value, options }) =>
                        cookieStore.set(name, value, options)
                    )
                },
            },
        }
    )
}

const VERIFICATION_BUCKET = 'vendor-verifications'

/** Chemin du fichier dans le bucket, à partir de l'URL signée enregistrée (qui expire au bout de 90 jours). */
function getServiceClient() {
    return createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    )
}

function storagePathFromUrl(url: unknown): string | null {
    if (typeof url !== 'string' || !url) return null
    const marker = `/${VERIFICATION_BUCKET}/`
    const i = url.indexOf(marker)
    if (i === -1) return null
    return decodeURIComponent(url.slice(i + marker.length).split('?')[0])
}

/**
 * Admin uniquement (déjà vérifié par l'appelant) : remplace les liens photo enregistrés
 * par des liens neufs valables 1 h, pour que les pièces restent visibles même après expiration.
 */
async function withFreshPhotoUrls<T extends Record<string, unknown>>(rows: T[]): Promise<T[]> {
    const svc = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const fields = ['id_photo_url', 'cni_photo_url', 'passport_photo_url', 'shop_photo_url'] as const
    return Promise.all(rows.map(async row => {
        const out: Record<string, unknown> = { ...row }
        for (const field of fields) {
            const path = storagePathFromUrl(row[field])
            if (!path) continue
            const { data } = await svc.storage.from(VERIFICATION_BUCKET).createSignedUrl(path, 60 * 60)
            if (data?.signedUrl) out[field] = data.signedUrl
        }
        return out as T
    }))
}

/** Soumettre une demande de vérification vendeur */
export async function submitVerification(input: {
    vendorProfileType?: 'particulier' | 'entreprise'
    rccmNumber?: string
    idType: 'cni' | 'passport' | 'permis'
    idPhotoUrl: string
    idPhotoBackUrl?: string
    managerName: string
    niuNumber?: string
    address: string
    addressLat?: number
    addressLng?: number
}) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }

    // Vérifier que c'est un vendeur
    const { data: profile } = await supabase
        .from('profiles')
        .select('role, verification_status')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'vendor') return { error: 'Réservé aux vendeurs' }
    if (profile?.verification_status === 'verified') return { error: 'Votre compte est déjà vérifié' }
    // Une seule demande à la fois : la demande en attente fait foi (le statut du profil
    // peut rester « unverified », la base refusant parfois ce changement côté vendeur).
    const { data: pendingRow } = await supabase
        .from('vendor_verifications')
        .select('id')
        .eq('vendor_id', user.id)
        .eq('status', 'pending')
        .limit(1)
        .maybeSingle()
    if (pendingRow) return { error: 'Vos documents ont déjà été envoyés : un administrateur va les examiner. Pas besoin de les renvoyer.' }

    const parsed = VendorVerificationSubmitSchema.safeParse(input)
    if (!parsed.success) {
        const first = parsed.error.flatten().fieldErrors
        const msg = Object.values(first).flat()[0] || 'Données invalides'
        return { error: msg }
    }
    const payload = parsed.data

    // Insérer la demande
    const { error: insertError } = await supabase
        .from('vendor_verifications')
        .insert({
            vendor_id: user.id,
            id_type: payload.idType,
            id_photo_url: payload.idPhotoUrl,
            manager_name: payload.managerName,
            rccm_number: payload.rccmNumber || null,
            niu_number: payload.niuNumber || null,
            address: payload.address,
            address_lat: payload.addressLat ?? null,
            address_lng: payload.addressLng ?? null,
            // Legacy fields — nullable via migration v2
            cni_name: payload.managerName,
            shop_photo_url: null,
            // cni_photo_url réutilisé pour stocker le verso (recto/verso CNI ou permis)
            cni_photo_url: payload.idPhotoBackUrl ?? null,
            passport_photo_url: null,
            momo_name: null,
            momo_number: null,
            // momo_operator réutilisé temporairement pour stocker le type de profil vendeur
            momo_operator: payload.vendorProfileType ?? 'entreprise',
        })

    if (insertError) return { error: insertError.message }

    // Mettre à jour le statut du profil
    await supabase
        .from('profiles')
        .update({ verification_status: 'pending' })
        .eq('id', user.id)

    void trackBehaviorEvent({ session_id: `server-${user.id.slice(0, 8)}`, event_type: 'vendor_verification_submitted', user_type: 'connected', user_id: user.id, shop_id: user.id, metadata: { vendor_profile_type: input.vendorProfileType ?? 'entreprise' } })

    // Récupérer le profil vendeur pour l'email admin
    const { data: vendorProfile } = await supabase
        .from('profiles')
        .select('first_name, last_name, shop_name, store_name, vendor_type, city')
        .eq('id', user.id)
        .single()

    const vendorName  = vendorProfile ? `${vendorProfile.first_name ?? ''} ${vendorProfile.last_name ?? ''}`.trim() : 'Vendeur'
    const shopName    = vendorProfile?.shop_name ?? vendorProfile?.store_name ?? 'Sans nom'
    const vendorType  = effectiveVendorType(vendorProfile?.vendor_type) ?? 'marketplace'
    const vendorCity  = vendorProfile?.city ?? 'Non précisée'

    // Notifier les admins (notification in-app + email)
    const { data: admins } = await supabase
        .from('profiles')
        .select('id, email')
        .eq('role', 'admin')

    // Notifications admin APRÈS la réponse : le vendeur n'attend pas les e-mails,
    // et Vercel les laisse bien partir (sinon ils pouvaient être coupés).
    after(async () => {
        const jobs: Promise<unknown>[] = []
        const notifiedEmails = new Set<string>()
        for (const admin of admins || []) {
            jobs.push(createNotification(
                admin.id,
                'vendor_verification',
                'Nouvelle demande de vérification',
                `Un vendeur a soumis une demande de vérification.`,
                '/admin/verifications'
            ).catch(() => {}))
            if (admin.email) {
                notifiedEmails.add(admin.email.toLowerCase())
                jobs.push(sendAdminNewVerificationEmail(admin.email, vendorName, shopName, vendorType, vendorCity)
                    .catch((err) => console.error('[verif] email admin:', err)))
            }
        }
        // Adresse de notification configurable via variable d'environnement
        const envAdminEmail = process.env.ADMIN_NOTIFICATION_EMAIL
        if (envAdminEmail && !notifiedEmails.has(envAdminEmail.toLowerCase())) {
            jobs.push(sendAdminNewVerificationEmail(envAdminEmail, vendorName, shopName, vendorType, vendorCity)
                .catch((err) => console.error('[verif] email admin (env):', err)))
        }
        await Promise.allSettled(jobs)
    })

    return { success: true }
}

/**
 * Vendeur : renouvelle sa connexion côté serveur (à partir des cookies) et renvoie SON propre
 * jeton, pour l'envoi des photos. Secours quand le navigateur n'arrive pas à le renouveler
 * (réseau lent, page restée en arrière-plan pendant la prise de photo).
 */
export async function getVerificationUploadSession(): Promise<{ token: string; expiresAt: number | null } | { error: 'logged_out' }> {
    const supabase = await getSupabase()
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) return { error: 'logged_out' }
    // Contrôle auprès de Supabase : le jeton correspond bien à un compte connecté.
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'logged_out' }
    return { token: session.access_token, expiresAt: session.expires_at ?? null }
}

/** Délai avant de pouvoir relancer l'admin (une seule relance par demande). */
const VERIFICATION_REMINDER_DELAY_MS = 24 * 60 * 60 * 1000

/**
 * Vendeur : relance l'administrateur pour sa demande en attente.
 * UNE seule relance par demande, possible 24 h après l'envoi. La trace est gardée dans
 * `app_metadata.verification_reminder` du compte (non modifiable par le vendeur) : pas de SQL.
 */
export async function remindVerificationAdmin(): Promise<{ success: true } | { error: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }

    const { data: pending } = await supabase
        .from('vendor_verifications')
        .select('id, created_at')
        .eq('vendor_id', user.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    if (!pending) return { error: 'Aucune demande en attente.' }

    if (Date.now() - new Date(pending.created_at).getTime() < VERIFICATION_REMINDER_DELAY_MS) {
        return { error: 'Vous pourrez relancer 24 h après l’envoi de vos documents.' }
    }

    const svc = getServiceClient()
    const { data: fresh, error: readErr } = await svc.auth.admin.getUserById(user.id)
    if (readErr || !fresh?.user) return { error: 'Relance impossible pour le moment. Réessayez.' }
    const appMeta = (fresh.user.app_metadata || {}) as Record<string, unknown>
    const prev = appMeta.verification_reminder as { verification_id?: string } | undefined
    if (prev?.verification_id === pending.id) return { error: 'Vous avez déjà relancé l’administrateur pour cette demande.' }

    // On note la relance AVANT d'envoyer : mieux vaut ne pas relancer qu'envoyer deux fois.
    const sentAt = new Date().toISOString()
    const { error: markErr } = await svc.auth.admin.updateUserById(user.id, {
        app_metadata: { ...appMeta, verification_reminder: { verification_id: pending.id, sent_at: sentAt } },
    })
    if (markErr) return { error: 'Relance impossible pour le moment. Réessayez.' }

    const { data: vp } = await svc
        .from('profiles')
        .select('first_name, last_name, shop_name, store_name, city')
        .eq('id', user.id)
        .maybeSingle()
    const vendorName = `${vp?.first_name ?? ''} ${vp?.last_name ?? ''}`.trim() || 'Un vendeur'
    const shopName = vp?.shop_name ?? vp?.store_name ?? 'Sans nom'
    const { data: admins } = await svc.from('profiles').select('id, email').eq('role', 'admin')

    after(async () => {
        const jobs: Promise<unknown>[] = []
        const since = new Date(pending.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Africa/Brazzaville' })
        const emails = new Set<string>()
        for (const a of admins || []) {
            jobs.push(createNotification(
                a.id,
                'vendor_verification',
                'Relance : vérification en attente',
                `${vendorName} (${shopName}) attend la vérification de ses documents depuis le ${since}.`,
                '/admin/verifications'
            ).catch(() => {}))
            if (a.email) emails.add(String(a.email).toLowerCase())
        }
        const envAdmin = process.env.ADMIN_NOTIFICATION_EMAIL
        if (envAdmin) emails.add(envAdmin.toLowerCase())
        const subject = `Relance : ${shopName} attend la vérification de ses documents`
        const html = layout({
            badge: 'Relance vendeur',
            title: 'Une vérification attend votre réponse',
            body: `<p style="margin:0 0 14px;font-size:15px;line-height:1.6"><b>${escapeHtml(vendorName)}</b> (boutique <b>${escapeHtml(shopName)}</b>${vp?.city ? `, ${escapeHtml(vp.city)}` : ''}) a envoyé ses documents le ${since} et attend toujours une réponse.</p>
              <div style="text-align:center;margin:22px 0 8px">${button(`${SITE}/admin/verifications`, 'Voir les vérifications')}</div>`,
            footer: 'Le vendeur ne peut relancer qu’une seule fois par demande.',
        })
        for (const to of emails) {
            jobs.push(sendBrevoEmail({ to: { email: to }, subject, html, tags: ['verification_reminder'] })
                .catch(err => console.error('[verif] relance admin:', err)))
        }
        await Promise.allSettled(jobs)
    })

    return { success: true }
}

/** Récupérer le statut de vérification du vendeur connecté */
export async function getVerificationStatus() {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { verification: null }

    const { data } = await supabase
        .from('vendor_verifications')
        .select('*')
        .eq('vendor_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single()

    return { verification: data }
}

/** Admin : récupérer les vérifications en attente */
export async function adminGetPendingVerifications() {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { verifications: [] }

    // Vérifier admin
    const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'admin') return { verifications: [] }

    const { data } = await supabase
        .from('vendor_verifications')
        .select(`
            *,
            vendor:profiles!vendor_id (
                id, first_name, last_name, shop_name, store_name, email, phone, city,
                subscription_plan, avatar_url, created_at
            )
        `)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })

    return { verifications: await withFreshPhotoUrls(data || []) }
}

/** Admin : récupérer toutes les vérifications (historique) */
export async function adminGetAllVerifications() {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { verifications: [] }

    const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'admin') return { verifications: [] }

    const { data } = await supabase
        .from('vendor_verifications')
        .select(`
            *,
            vendor:profiles!vendor_id (
                id, first_name, last_name, shop_name, store_name, email, phone, city,
                subscription_plan, avatar_url
            )
        `)
        .order('created_at', { ascending: false })
        .limit(100)

    return { verifications: await withFreshPhotoUrls(data || []) }
}

/** Admin : approuver une vérification */
export async function adminApproveVerification(verificationId: string) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }

    const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'admin') return { error: 'Non autorisé' }

    const { data: verRow } = await supabase
        .from('vendor_verifications')
        .select('vendor_id')
        .eq('id', verificationId)
        .single()

    if (!verRow?.vendor_id) return { error: 'Demande introuvable' }

    const zAp = await assertAdminCanActOnVendorCity(supabase, user.id, verRow.vendor_id)
    if (zAp.error) return { error: zAp.error }

    // Appeler la fonction RPC
    const { error } = await supabase.rpc('approve_vendor_verification', {
        p_verification_id: verificationId,
        p_admin_id: user.id,
    })

    if (error) return { error: error.message }

    // Récupérer le vendeur pour la notification
    const { data: verification } = await supabase
        .from('vendor_verifications')
        .select('vendor_id')
        .eq('id', verificationId)
        .single()

    if (verification) {
        after(() => createNotification(
            verification.vendor_id,
            'verification_approved',
            'Compte vérifié !',
            'Votre compte vendeur a été vérifié avec succès. Vous pouvez maintenant publier vos produits.',
            '/vendor/dashboard'
        ).catch(() => {}))

        // Récupérer email + infos vendeur pour l'email de bienvenue
        const { data: vp } = await supabase
            .from('profiles')
            .select('email, first_name, shop_name, store_name, vendor_type')
            .eq('id', verification.vendor_id)
            .single()

        if (vp?.email) {
            const vName    = vp.first_name ?? 'Vendeur'
            const vShop    = vp.shop_name ?? vp.store_name ?? 'Votre boutique'
            const vType    = effectiveVendorType(vp.vendor_type) ?? 'marketplace'
            // after() : l'e-mail part même une fois la réponse renvoyée à l'admin
            after(() => sendVendorApprovedEmail(vp.email, vName, vShop, vType).catch(() => {}))
        }
    }

    return { success: true }
}

/** Admin : refuser une vérification */
export async function adminRejectVerification(verificationId: string, reason: string) {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }

    const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'admin') return { error: 'Non autorisé' }

    if (!reason.trim()) return { error: 'Le motif de refus est obligatoire' }

    const { data: verRej } = await supabase
        .from('vendor_verifications')
        .select('vendor_id')
        .eq('id', verificationId)
        .single()

    if (!verRej?.vendor_id) return { error: 'Demande introuvable' }

    const zRej = await assertAdminCanActOnVendorCity(supabase, user.id, verRej.vendor_id)
    if (zRej.error) return { error: zRej.error }

    const { error } = await supabase.rpc('reject_vendor_verification', {
        p_verification_id: verificationId,
        p_admin_id: user.id,
        p_reason: reason.trim(),
    })

    if (error) return { error: error.message }

    // Notifier le vendeur
    const { data: verification } = await supabase
        .from('vendor_verifications')
        .select('vendor_id')
        .eq('id', verificationId)
        .single()

    if (verification) {
        after(() => createNotification(
            verification.vendor_id,
            'verification_rejected',
            'Vérification refusée',
            `Votre demande de vérification a été refusée : ${reason.trim()}. Vous pouvez soumettre une nouvelle demande.`,
            '/vendor/verification'
        ).catch(() => {}))

        // Récupérer email + prénom vendeur pour l'email de refus
        const { data: vp } = await supabase
            .from('profiles')
            .select('email, first_name')
            .eq('id', verification.vendor_id)
            .single()

        if (vp?.email) {
            after(() => sendVendorRejectedEmail(vp.email, vp.first_name ?? 'Vendeur', reason.trim()).catch(() => {}))
        }
    }

    return { success: true }
}

/** Admin : vendeurs non vérifiés qui n'ont aucune demande en attente (pièces jamais reçues) */
export interface WaitingVendorReminderInfo {
    count: number
    last: {
        sent_at: string
        trigger: 'auto' | 'manual'
        status: 'sent' | 'failed'
        error: string | null
        delivery: BrevoDeliveryState
    } | null
    nextAutoAt: string | null
}

export async function adminGetVendorsWithoutRequest(): Promise<{
    vendors: any[]
    reminders: Record<string, WaitingVendorReminderInfo>
    remindersReady: boolean
    brevoReady: boolean
}> {
    const empty = { vendors: [], reminders: {}, remindersReady: false, brevoReady: false }
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return empty

    const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .single()

    if (profile?.role !== 'admin') return empty

    const svc = getServiceClient()
    const vendors = await getWaitingVendors(svc)
    const ids = vendors.map(v => v.id)
    const [{ data: extra }, history] = await Promise.all([
        ids.length ? svc.from('profiles').select('id, phone, city').in('id', ids) : Promise.resolve({ data: [] as any[] }),
        getReminderHistory(svc, ids),
    ])
    const extraMap = new Map(((extra || []) as any[]).map(r => [r.id, r]))

    const reminders: Record<string, WaitingVendorReminderInfo> = {}
    if (history) {
        // État Brevo (délivré / ouvert…) du dernier e-mail de chaque vendeur
        const lastRows = ids.map(id => history.find(h => h.vendor_id === id)).filter(Boolean) as ReminderRow[]
        const states = await Promise.all(lastRows.map(r =>
            r.status === 'sent' && r.provider_message_id ? getBrevoDeliveryState(r.provider_message_id) : Promise.resolve('unknown' as BrevoDeliveryState)
        ))
        const stateById = new Map(lastRows.map((r, i) => [r.vendor_id, states[i]]))
        for (const v of vendors) {
            const mine = history.filter(h => h.vendor_id === v.id)
            const autoSent = mine.filter(h => h.trigger === 'auto' && h.status === 'sent').length
            const last = mine[0]
            let nextAutoAt: string | null = null
            if (autoSent < AUTO_REMINDER_DAYS.length && v.email) {
                const due = new Date(v.created_at).getTime() + AUTO_REMINDER_DAYS[autoSent] * 86_400_000
                const gap = last ? new Date(last.sent_at).getTime() + 36 * 3_600_000 : 0
                nextAutoAt = new Date(Math.max(due, gap, Date.now())).toISOString()
            }
            reminders[v.id] = {
                count: mine.filter(h => h.status === 'sent').length,
                last: last ? {
                    sent_at: last.sent_at,
                    trigger: last.trigger,
                    status: last.status,
                    error: last.error,
                    delivery: stateById.get(v.id) ?? 'unknown',
                } : null,
                nextAutoAt,
            }
        }
    }

    return {
        vendors: vendors.map(v => ({ ...v, ...(extraMap.get(v.id) || {}) })),
        reminders,
        remindersReady: history !== null,
        brevoReady: isBrevoConfigured(),
    }
}

/** Admin : envoie tout de suite une relance e-mail à un vendeur bloqué. */
export async function adminSendVerificationReminder(vendorId: string): Promise<{ success: true } | { error: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Non connecté' }
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return { error: 'Réservé aux administrateurs' }

    const zone = await assertAdminCanActOnVendorCity(supabase, user.id, vendorId)
    if (zone.error) return { error: zone.error }

    if (!isBrevoConfigured()) return { error: 'Envoi d’e-mails pas encore activé (clé Brevo manquante sur Vercel).' }

    const svc = getServiceClient()
    const vendor = (await getWaitingVendors(svc)).find(v => v.id === vendorId)
    if (!vendor) return { error: 'Ce vendeur a déjà envoyé ses pièces ou est déjà vérifié.' }

    const history = await getReminderHistory(svc, [vendorId])
    if (history === null) return { error: 'Journal des relances absent : appliquez d’abord la migration SQL.' }
    const last = history[0]
    if (last && last.status === 'sent' && Date.now() - new Date(last.sent_at).getTime() < 10 * 60_000) {
        return { error: 'Une relance vient déjà de partir il y a moins de 10 minutes.' }
    }

    const res = await sendVerificationReminder(svc, vendor, {
        number: history.filter(h => h.status === 'sent').length + 1,
        trigger: 'manual',
        sentBy: user.id,
    })
    return res.ok ? { success: true } : { error: `Échec de l’envoi : ${res.error}` }
}
