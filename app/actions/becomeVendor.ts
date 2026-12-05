'use server'

import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { after } from 'next/server'
import { FEATURES } from '@/lib/featureFlags'
import { DELIVERY_CITY_LIST } from '@/lib/deliveryZones'
import { isBrevoConfigured } from '@/lib/brevo'
import { VENDOR_SELECT, sendNewVendorAlert, type VendorProfileLite } from '@/lib/vendorLifecycleEmails'

/**
 * Passage client → vendeur.
 * Fait côté serveur (service_role) : le trigger protect_profiles_sensitive_columns interdit
 * à un utilisateur de changer lui-même son rôle depuis le navigateur.
 */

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

export interface BuyerInfoForUpgrade {
    first_name: string | null
    last_name: string | null
    phone: string | null
    city: string | null
    email: string | null
}

/** Informations déjà connues du client connecté (pour pré-remplir « Devenir vendeur »). */
export async function getBuyerInfoForUpgrade(): Promise<
    { status: 'buyer'; info: BuyerInfoForUpgrade } | { status: 'vendor' | 'other' | 'no_profile' | 'not_logged_in' }
> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { status: 'not_logged_in' }
    const { data: p } = await getServiceClient()
        .from('profiles')
        .select('role, first_name, last_name, phone, city, email')
        .eq('id', user.id)
        .maybeSingle()
    if (!p || !p.first_name) return { status: 'no_profile' }
    if (p.role === 'vendor') return { status: 'vendor' }
    if (p.role !== 'buyer') return { status: 'other' }
    return {
        status: 'buyer',
        info: { first_name: p.first_name, last_name: p.last_name, phone: p.phone, city: p.city, email: p.email || user.email || null },
    }
}

const VENDOR_TYPE_ENABLED: Record<string, boolean> = {
    marketplace: true,
    immobilier: FEATURES.immobilier,
    patisserie: FEATURES.patisserie,
    restaurant: FEATURES.restaurant,
    hotel: FEATURES.hotel,
}

/** Téléphone du Congo : 9 chiffres (06…, 05…, 04…), stocké au format +242XXXXXXXXX. */
function normalizeCongoPhone(raw: string): string | null {
    let d = raw.replace(/\D/g, '')
    if (d.startsWith('00242')) d = d.slice(5)
    else if (d.startsWith('242') && d.length === 12) d = d.slice(3)
    return d.length === 9 ? `+242${d}` : null
}

export async function upgradeBuyerToVendor(input: {
    shopName: string
    vendorType: string
    acceptVendorTerms: boolean
    /** Infos modifiées ou complétées ; absent = garder les infos actuelles */
    info?: { firstName?: string; lastName?: string; phone?: string; city?: string }
}): Promise<{ success: true } | { error: string }> {
    const supabase = await getSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: 'Votre session a expiré. Reconnectez-vous puis réessayez.' }

    const shopName = (input.shopName || '').trim()
    if (shopName.length < 2) return { error: 'Veuillez renseigner le nom de votre boutique.' }
    if (shopName.length > 60) return { error: 'Le nom de la boutique est trop long (60 caractères maximum).' }
    if (!input.acceptVendorTerms) return { error: 'Veuillez accepter les conditions vendeur.' }
    const vendorType = VENDOR_TYPE_ENABLED[input.vendorType] ? input.vendorType : 'marketplace'

    const svc = getServiceClient()
    const { data: current } = await svc
        .from('profiles')
        .select('role, first_name, last_name, phone, city')
        .eq('id', user.id)
        .maybeSingle()
    if (!current?.first_name) return { error: 'Complétez d’abord votre profil.' }
    if (current.role === 'vendor') return { success: true }
    if (current.role !== 'buyer') return { error: 'Ce compte ne peut pas devenir vendeur.' }

    // Infos personnelles : celles saisies, sinon celles déjà enregistrées
    const firstName = (input.info?.firstName ?? current.first_name ?? '').trim()
    const lastName = (input.info?.lastName ?? current.last_name ?? '').trim()
    const city = (input.info?.city ?? current.city ?? '').trim()
    const phoneRaw = input.info?.phone ?? current.phone ?? ''
    const phone = normalizeCongoPhone(phoneRaw)

    if (!firstName || firstName.length > 50) return { error: 'Veuillez indiquer votre prénom.' }
    if (lastName.length > 50) return { error: 'Nom trop long.' }
    if (!phone) return { error: 'Numéro de téléphone invalide : 9 chiffres, par exemple 06 123 4567.' }
    if (!city || !(DELIVERY_CITY_LIST as readonly string[]).includes(city)) return { error: 'Veuillez choisir votre ville.' }

    const now = new Date().toISOString()
    const { error } = await svc
        .from('profiles')
        .update({
            role: 'vendor',
            first_name: firstName,
            last_name: lastName,
            full_name: `${firstName} ${lastName}`.trim(),
            phone,
            city,
            shop_name: shopName,
            vendor_type: vendorType,
            subscription_plan: vendorType === 'immobilier' ? 'immo_free' : vendorType === 'hotel' ? 'hotel_free' : 'gratuit',
            verification_status: 'unverified',
            vendor_terms_accepted_at: now,
            updated_at: now,
        })
        .eq('id', user.id)
        .eq('role', 'buyer')
    if (error) {
        console.error('[becomeVendor] update:', error.message)
        return { error: 'Impossible d’activer votre boutique pour le moment. Réessayez dans un instant.' }
    }

    // Alerte admin « nouveau vendeur » (Brevo), après la réponse
    if (isBrevoConfigured()) after(async () => {
        try {
            const { data: v } = await svc.from('profiles').select(VENDOR_SELECT).eq('id', user.id).maybeSingle()
            if (v) await sendNewVendorAlert(svc, v as unknown as VendorProfileLite, 'signup')
        } catch (err) {
            console.error('[becomeVendor] alerte admin:', err)
        }
    })

    return { success: true }
}
