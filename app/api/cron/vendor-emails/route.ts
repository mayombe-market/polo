import { createClient } from '@supabase/supabase-js'
import { runVendorLifecycleEmails } from '@/lib/vendorLifecycleEmails'
import { runAdPendingReminders } from '@/lib/adCampaignEmails'
import { runIncompleteSignupReminders } from '@/lib/incompleteSignups'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Robot quotidien (9 h, heure du Congo) — e-mails automatiques vendeurs via Brevo :
 * rattrapage des alertes « nouveau vendeur », « publiez votre premier produit », résumés du lundi,
 * rappel admin des pubs payées qui attendent depuis plus de 24 h,
 * relance unique des inscriptions récentes non terminées (20 h à 7 jours).
 * Protégé par `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron). Sans BREVO_API_KEY, il ne fait rien.
 */
export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET
    if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
        return new Response('Unauthorized', { status: 401 })
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) return new Response('Missing SUPABASE_SERVICE_ROLE_KEY', { status: 500 })

    const client = createClient(url, key)
    const result = await runVendorLifecycleEmails(client)
    const ads = await runAdPendingReminders(client).catch(err => ({ planned: [], sent: 0, failed: 1, skipped: String(err) }))
    const signups = await runIncompleteSignupReminders(client).catch(err => ({ sent: 0, failed: 1, skipped: String(err) }))
    console.log('[cron:vendor-emails]', JSON.stringify({ ...result, newVendorAlerts: result.newVendorAlerts.length, firstProduct: result.firstProduct.length, weeklyVendor: result.weeklyVendor.length, weeklyAdmin: result.weeklyAdmin.length, ads: { ...ads, planned: ads.planned.length }, signups }))
    return Response.json({ ok: true, skipped: result.skipped, sent: result.sent + ads.sent + signups.sent, failed: result.failed + ads.failed + signups.failed, adsSkipped: ads.skipped, signupsSkipped: signups.skipped })
}
