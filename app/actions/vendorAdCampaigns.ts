'use server'

import { assertAdminCanActOnVendorCity } from '@/lib/adminZoneServer'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import {
    priceForCampaign,
    isDurationDays,
    type AdPlacement,
    type AdDurationDays,
    FREE_AD_METHOD,
    FREE_AD_DURATIONS,
    placementName,
} from '@/lib/adCampaignPricing'
import { FEATURES } from '@/lib/featureFlags'
import { createNotification } from '@/app/actions/notifications'
import { after } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { notifyAdDecision, notifyAdPaid } from '@/lib/adCampaignEmails'

/** E-mails pubs (Brevo) envoyés après la réponse, sans bloquer l'action. */
function emailAfter(task: (svc: ReturnType<typeof createClient>) => Promise<void>) {
    after(async () => {
        try {
            const url = process.env.NEXT_PUBLIC_SUPABASE_URL
            const key = process.env.SUPABASE_SERVICE_ROLE_KEY
            if (!url || !key) return
            await task(createClient(url, key))
        } catch (err) {
            console.error('[ad-emails]', err)
        }
    })
}

async function getSupabase() {
    const cookieStore = await cookies()
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
                },
            },
        }
    )
}

async function requireVendor() {
    const supabase = await getSupabase()
    const {
        data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw new Error('Non authentifié')
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'vendor') throw new Error('Accès réservé aux vendeurs')
    return { supabase, user }
}

async function requireAdmin() {
    const supabase = await getSupabase()
    const {
        data: { user },
    } = await supabase.auth.getUser()
    if (!user) throw new Error('Non authentifié')
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') throw new Error('Accès refusé')
    return { supabase, user }
}

export type SubmitVendorAdCampaignInput = {
    linkUrl?: string          // auto-construit pour patisserie / restaurant
    linkType: 'product' | 'store' | 'patisserie' | 'restaurant'
    imageUrl: string
    title?: string
    description?: string
    placement: AdPlacement
    durationDays: AdDurationDays
}

/** Création — statut pending_payment */
export async function submitVendorAdCampaign(input: SubmitVendorAdCampaignInput) {
    const { supabase, user } = await requireVendor()

    const img = input.imageUrl?.trim()
    if (!img) return { error: 'Image obligatoire' }
    if (!isDurationDays(input.durationDays)) return { error: 'Durée invalide' }
    if (input.placement !== 'hero' && input.placement !== 'tile') return { error: 'Emplacement invalide' }

    const price_fcfa = priceForCampaign(input.placement, input.durationDays)

    let link: string

    if (input.linkType === 'patisserie' || input.linkType === 'restaurant') {
        // Vérifier que le vendor_type correspond
        const { data: prof } = await supabase
            .from('profiles')
            .select('vendor_type')
            .eq('id', user.id)
            .single()
        if (prof?.vendor_type !== input.linkType) {
            return { error: 'Type de boutique incompatible avec votre compte' }
        }
        link = `/${input.linkType}/${user.id}`
    } else {
        const rawLink = input.linkUrl?.trim()
        if (!rawLink) return { error: 'Lien obligatoire' }
        link = rawLink

        // Vérifier que le lien correspond bien au vendeur
        if (input.linkType === 'product') {
            const productId = extractUuidFromPath(link, 'product')
            if (!productId) return { error: 'Lien produit invalide' }
            const { data: p } = await supabase.from('products').select('seller_id').eq('id', productId).single()
            if (!p || p.seller_id !== user.id) return { error: 'Ce produit ne vous appartient pas' }
        } else {
            const storeId = extractUuidFromPath(link, 'store')
            if (!storeId || storeId !== user.id) return { error: "Lien boutique : utilisez l'URL de votre boutique" }
        }
    }

    const { data: newCampaign, error } = await supabase
        .from('vendor_ad_campaigns')
        .insert({
            seller_id: user.id,
            link_url: link,
            link_type: input.linkType,
            image_url: img,
            title: input.title?.trim() || null,
            description: input.description?.trim() || null,
            placement: input.placement,
            duration_days: input.durationDays,
            price_fcfa,
            status: 'pending_payment',
        })
        .select('id, price_fcfa, title, image_url, link_url, link_type, placement, duration_days, status')
        .single()

    if (error) return { error: error.message }
    revalidatePath('/vendor/ad-campaigns')
    return { success: true, campaign: newCampaign }
}

function extractUuidFromPath(url: string, segment: 'product' | 'store'): string | null {
    try {
        const u = url.includes('http') ? new URL(url) : new URL(url, 'https://mayombe-market.com')
        const parts = u.pathname.split('/').filter(Boolean)
        const i = parts.indexOf(segment)
        if (i >= 0 && parts[i + 1]) return parts[i + 1]
        return null
    } catch {
        return null
    }
}

export type VendorAdPaymentMethod = 'mobile_money' | 'airtel_money'

export type DeclareVendorAdPaymentInput = {
    payment_method: VendorAdPaymentMethod
    /** 10 chiffres */
    transaction_id: string
    /** Si absent, généré automatiquement à partir de la méthode et de l'ID */
    payment_note?: string | null
}

function labelForVendorAdPaymentMethod(m: VendorAdPaymentMethod): string {
    return m === 'mobile_money' ? 'MTN Mobile Money' : 'Airtel Money'
}

/** Après paiement déclaré : passage en attente de validation admin */
export async function declareVendorAdPayment(campaignId: string, input: DeclareVendorAdPaymentInput) {
    const { supabase, user } = await requireVendor()

    const method = input.payment_method
    if (method !== 'mobile_money' && method !== 'airtel_money') {
        return { error: 'Mode de paiement invalide' }
    }

    const digits = String(input.transaction_id ?? '').replace(/\D/g, '')
    if (!/^\d{10}$/.test(digits)) {
        return { error: 'Le code de transaction doit contenir exactement 10 chiffres' }
    }

    const note =
        input.payment_note?.trim() ||
        `${labelForVendorAdPaymentMethod(method)} — ID: ${digits}`

    const { data: row } = await supabase
        .from('vendor_ad_campaigns')
        .select('id, seller_id, status')
        .eq('id', campaignId)
        .single()

    if (!row || row.seller_id !== user.id) return { error: 'Campagne introuvable' }
    if (row.status !== 'pending_payment') return { error: 'Statut incompatible' }

    const { error } = await supabase
        .from('vendor_ad_campaigns')
        .update({
            status: 'pending_review',
            payment_method: method,
            transaction_id: digits,
            payment_note: note,
            paid_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        })
        .eq('id', campaignId)

    if (error) return { error: error.message }
    emailAfter(svc => notifyAdPaid(svc, campaignId))
    revalidatePath('/vendor/ad-campaigns')
    revalidatePath('/admin/ads')
    return { success: true }
}

export async function cancelVendorAdCampaign(campaignId: string) {
    const { supabase, user } = await requireVendor()
    const { data: row } = await supabase
        .from('vendor_ad_campaigns')
        .select('seller_id, status')
        .eq('id', campaignId)
        .single()

    if (!row || row.seller_id !== user.id) return { error: 'Introuvable' }
    if (row.status !== 'pending_payment') return { error: 'Annulation impossible à ce stade' }

    const { error } = await supabase
        .from('vendor_ad_campaigns')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', campaignId)

    if (error) return { error: error.message }
    revalidatePath('/vendor/ad-campaigns')
    return { success: true }
}

export async function adminApproveVendorAdCampaign(
    campaignId: string,
    options?: { startDateIso?: string; displayOrder?: number }
) {
    const { supabase, user } = await requireAdmin()

    const { data: row } = await supabase.from('vendor_ad_campaigns').select('*').eq('id', campaignId).single()

    if (!row) return { error: 'Campagne introuvable' }

    const z = await assertAdminCanActOnVendorCity(supabase, user.id, row.seller_id as string)
    if (z.error) return { error: z.error }
    if (row.status !== 'pending_review') return { error: 'La campagne doit être en attente de validation (paiement déclaré)' }

    const start = options?.startDateIso ? new Date(options.startDateIso) : new Date()
    if (Number.isNaN(start.getTime())) return { error: 'Date de début invalide' }

    const end = new Date(start)
    end.setDate(end.getDate() + Number(row.duration_days))

    const { error } = await supabase
        .from('vendor_ad_campaigns')
        .update({
            status: 'active',
            start_date: start.toISOString(),
            end_date: end.toISOString(),
            reviewed_at: new Date().toISOString(),
            reviewed_by: user.id,
            display_order: options?.displayOrder ?? row.display_order ?? 0,
            updated_at: new Date().toISOString(),
        })
        .eq('id', campaignId)

    if (error) return { error: error.message }

    // Notifier le vendeur
    if (row.seller_id) {
        const startFmt = start.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
        const endFmt = end.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
        createNotification(
            row.seller_id as string,
            'ad_approved',
            'Publicité activée ✓',
            `Votre publicité (${placementName(String(row.placement))}) est en ligne du ${startFmt} au ${endFmt}.`,
            '/vendor/ad-campaigns',
        ).catch(() => {})
    }
    emailAfter(svc => notifyAdDecision(svc, campaignId, 'approved'))

    revalidatePath('/')
    revalidatePath('/admin/ads')
    return { success: true }
}

export async function adminRejectVendorAdCampaign(campaignId: string, reason: string) {
    const { supabase, user } = await requireAdmin()
    const r = reason?.trim()
    if (!r) return { error: 'Motif obligatoire' }

    const { data: pre } = await supabase.from('vendor_ad_campaigns').select('seller_id').eq('id', campaignId).single()
    if (!pre) return { error: 'Campagne introuvable' }
    const zr = await assertAdminCanActOnVendorCity(supabase, user.id, pre.seller_id as string)
    if (zr.error) return { error: zr.error }

    const { error } = await supabase
        .from('vendor_ad_campaigns')
        .update({
            status: 'rejected',
            reject_reason: r,
            reviewed_at: new Date().toISOString(),
            reviewed_by: user.id,
            updated_at: new Date().toISOString(),
        })
        .eq('id', campaignId)

    if (error) return { error: error.message }

    // Notifier le vendeur
    if (pre.seller_id) {
        createNotification(
            pre.seller_id as string,
            'ad_rejected',
            'Publicité refusée',
            `Votre campagne publicitaire a été refusée. Motif : ${r}`,
            '/vendor/ad-campaigns',
        ).catch(() => {})
    }
    emailAfter(svc => notifyAdDecision(svc, campaignId, 'rejected'))

    revalidatePath('/')
    revalidatePath('/admin/ads')
    return { success: true }
}

export type AdminListCampaignsResult =
    | { ok: true; campaigns: any[] }
    | { ok: false; campaigns: []; error: string }

/** Liste admin : toutes les campagnes (filtre visuel / actions côté client selon zone). */
export async function adminListVendorAdCampaigns(): Promise<AdminListCampaignsResult> {
    try {
        const { supabase } = await requireAdmin()

        const all = await supabase.from('vendor_ad_campaigns').select('*').order('created_at', { ascending: false }).limit(500)
        if (all.error) return { ok: false, campaigns: [], error: all.error.message }
        return { ok: true, campaigns: all.data || [] }
    } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : 'Erreur inconnue'
        return { ok: false, campaigns: [], error: msg }
    }
}

export async function listMyVendorAdCampaigns() {
    const { supabase, user } = await requireVendor()
    const { data, error } = await supabase
        .from('vendor_ad_campaigns')
        .select('*')
        .eq('seller_id', user.id)
        .order('created_at', { ascending: false })

    if (error) return { error: error.message, campaigns: [] }
    return { campaigns: data || [] }
}

/**
 * Retourne pour chaque jour des 90 prochains jours le nombre de slots Hero occupés.
 * Comptabilise active + pending_review (Option A : les campagnes en attente de validation réservent le slot).
 * Max = MAX_HERO_SLIDES (7). Utilisé par le calendrier intelligent du modal pub.
 */
export async function getHeroSlotsByDay(): Promise<{ ok: true; slots: Record<string, number> } | { ok: false; error: string }> {
    try {
        const supabase = await getSupabase()
        const today = new Date()
        const horizon = new Date(today)
        horizon.setDate(horizon.getDate() + 90)

        const { data, error } = await supabase
            .from('vendor_ad_campaigns')
            .select('start_date, end_date, status, duration_days')
            .eq('placement', 'hero')
            .in('status', ['active', 'pending_review'])
            .not('start_date', 'is', null)
            .not('end_date', 'is', null)

        if (error) return { ok: false, error: error.message }

        // Construire un map jour → count
        const slots: Record<string, number> = {}

        for (const row of data || []) {
            const start = new Date(row.start_date!)
            const end = new Date(row.end_date!)
            const cur = new Date(start)
            while (cur < end) {
                if (cur >= today && cur <= horizon) {
                    const key = cur.toISOString().slice(0, 10)
                    slots[key] = (slots[key] || 0) + 1
                }
                cur.setDate(cur.getDate() + 1)
            }
        }

        return { ok: true, slots }
    } catch (e: unknown) {
        return { ok: false, error: e instanceof Error ? e.message : 'Erreur' }
    }
}

/**
 * Crée une campagne ET déclare immédiatement le paiement en une seule action.
 * Utilisé depuis le modal post-publication produit.
 */
export async function submitVendorAdCampaignWithPayment(input: SubmitVendorAdCampaignInput & {
    payment_method: VendorAdPaymentMethod
    transaction_id: string
    preferred_start_date?: string | null
}) {
    const { supabase, user } = await requireVendor()

    const img = input.imageUrl?.trim()
    if (!img) return { error: 'Image obligatoire' }
    if (!isDurationDays(input.durationDays)) return { error: 'Durée invalide' }
    if (input.placement !== 'hero' && input.placement !== 'tile') return { error: 'Emplacement invalide' }

    const digits = String(input.transaction_id ?? '').replace(/\D/g, '')
    if (!/^\d{10}$/.test(digits)) return { error: 'Le code de transaction doit contenir exactement 10 chiffres' }

    const method = input.payment_method
    if (method !== 'mobile_money' && method !== 'airtel_money') return { error: 'Mode de paiement invalide' }

    const price_fcfa = priceForCampaign(input.placement, input.durationDays)

    let link: string

    if (input.linkType === 'patisserie' || input.linkType === 'restaurant') {
        const { data: prof } = await supabase
            .from('profiles')
            .select('vendor_type')
            .eq('id', user.id)
            .single()
        if (prof?.vendor_type !== input.linkType) {
            return { error: 'Type de boutique incompatible avec votre compte' }
        }
        link = `/${input.linkType}/${user.id}`
    } else {
        const rawLink = input.linkUrl?.trim()
        if (!rawLink) return { error: 'Lien obligatoire' }
        link = rawLink
        if (input.linkType === 'product') {
            const productId = extractUuidFromPath(link, 'product')
            if (!productId) return { error: 'Lien produit invalide' }
            const { data: p } = await supabase.from('products').select('seller_id').eq('id', productId).single()
            if (!p || p.seller_id !== user.id) return { error: 'Ce produit ne vous appartient pas' }
        } else {
            const storeId = extractUuidFromPath(link, 'store')
            if (!storeId || storeId !== user.id) return { error: "Lien boutique invalide" }
        }
    }

    const { data: campaign, error: insertError } = await supabase
        .from('vendor_ad_campaigns')
        .insert({
            seller_id: user.id,
            link_url: link,
            link_type: input.linkType,
            image_url: img,
            title: input.title?.trim() || null,
            description: input.description?.trim() || null,
            placement: input.placement,
            duration_days: input.durationDays,
            price_fcfa,
            status: 'pending_review',
            payment_method: method,
            transaction_id: digits,
            payment_note: `${method === 'mobile_money' ? 'MTN Mobile Money' : 'Airtel Money'} — ID: ${digits}`,
            paid_at: new Date().toISOString(),
            // start_date stockée comme préférence vendeur — l'admin choisit la date finale
            start_date: input.preferred_start_date ? new Date(input.preferred_start_date).toISOString() : null,
        })
        .select('id')
        .single()

    if (insertError) return { error: insertError.message }
    if (!campaign) return { error: 'Campagne non créée' }
    emailAfter(svc => notifyAdPaid(svc, campaign.id as string))

    revalidatePath('/vendor/ad-campaigns')
    revalidatePath('/admin/ads')
    return { success: true, campaignId: campaign.id }
}

/* ───────────────────── Publicités OFFERTES (FEATURES.freeAds) ───────────────────── */

/** Le vendeur a-t-il déjà une pub offerte en attente ou en cours ? (limite : une à la fois) */
export async function getMyFreeAdStatus(): Promise<{ enabled: boolean; hasOngoing: boolean }> {
    if (!FEATURES.freeAds) return { enabled: false, hasOngoing: false }
    try {
        const { supabase, user } = await requireVendor()
        const { count } = await supabase
            .from('vendor_ad_campaigns')
            .select('id', { count: 'exact', head: true })
            .eq('seller_id', user.id)
            .eq('payment_method', FREE_AD_METHOD)
            .in('status', ['pending_review', 'active'])
        return { enabled: true, hasOngoing: (count ?? 0) > 0 }
    } catch {
        return { enabled: true, hasOngoing: false }
    }
}

/**
 * Pub offerte : pas de paiement, passe directement « en attente de validation ».
 * L'admin valide ou refuse comme d'habitude. Une seule pub offerte en cours par vendeur, 7 jours max.
 */
export async function submitFreeVendorAdCampaign(input: {
    productId: string
    imageUrl: string
    title?: string
    description?: string
    placement: AdPlacement
    durationDays: AdDurationDays
    preferred_start_date?: string | null
}) {
    if (!FEATURES.freeAds) return { error: 'Les publicités offertes sont terminées.' }
    const { supabase, user } = await requireVendor()

    const img = input.imageUrl?.trim()
    if (!img) return { error: 'Image obligatoire' }
    if (input.placement !== 'hero' && input.placement !== 'tile') return { error: 'Emplacement invalide' }
    if (!FREE_AD_DURATIONS.includes(input.durationDays)) return { error: 'Une publicité offerte dure 7 jours maximum.' }

    const { data: p } = await supabase.from('products').select('seller_id').eq('id', input.productId).single()
    if (!p || p.seller_id !== user.id) return { error: 'Ce produit ne vous appartient pas' }

    const { count } = await supabase
        .from('vendor_ad_campaigns')
        .select('id', { count: 'exact', head: true })
        .eq('seller_id', user.id)
        .eq('payment_method', FREE_AD_METHOD)
        .in('status', ['pending_review', 'active'])
    if ((count ?? 0) > 0) {
        return { error: 'Vous avez déjà une publicité offerte en cours. Vous pourrez en demander une autre quand elle sera terminée.' }
    }

    const { data: campaign, error } = await supabase
        .from('vendor_ad_campaigns')
        .insert({
            seller_id: user.id,
            link_url: `/product/${input.productId}`,
            link_type: 'product',
            image_url: img,
            title: input.title?.trim() || null,
            description: input.description?.trim() || null,
            placement: input.placement,
            duration_days: input.durationDays,
            // valeur normale conservée (affichée « offerte, valeur … »)
            price_fcfa: priceForCampaign(input.placement, input.durationDays),
            status: 'pending_review',
            payment_method: FREE_AD_METHOD,
            transaction_id: null,
            payment_note: 'Publicité offerte (lancement)',
            paid_at: new Date().toISOString(),
            start_date: input.preferred_start_date ? new Date(input.preferred_start_date).toISOString() : null,
        })
        .select('id')
        .single()

    if (error) return { error: error.message }
    if (!campaign) return { error: 'Campagne non créée' }
    emailAfter(svc => notifyAdPaid(svc, campaign.id as string))

    revalidatePath('/vendor/ad-campaigns')
    revalidatePath('/admin/ads')
    return { success: true, campaignId: campaign.id }
}
