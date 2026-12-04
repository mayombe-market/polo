import { createClient } from '@supabase/supabase-js'
import { runVendorLifecycleEmails } from '@/lib/vendorLifecycleEmails'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Robot quotidien (9 h, heure du Congo) — e-mails automatiques vendeurs via Brevo :
 * rattrapage des alertes « nouveau vendeur », « publiez votre premier produit », résumés du lundi.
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

    const result = await runVendorLifecycleEmails(createClient(url, key))
    console.log('[cron:vendor-emails]', JSON.stringify({ ...result, newVendorAlerts: result.newVendorAlerts.length, firstProduct: result.firstProduct.length, weeklyVendor: result.weeklyVendor.length, weeklyAdmin: result.weeklyAdmin.length }))
    return Response.json({ ok: true, skipped: result.skipped, sent: result.sent, failed: result.failed })
}
