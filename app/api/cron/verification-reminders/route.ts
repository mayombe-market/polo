import { createClient } from '@supabase/supabase-js'
import { runAutomaticReminders } from '@/lib/verificationReminders'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Robot quotidien : relance par e-mail (Brevo) les vendeurs qui n'ont pas envoyé leurs pièces.
 * Protégé par `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron).
 * Sans BREVO_API_KEY, il ne fait rien.
 */
export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET
    if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
        return new Response('Unauthorized', { status: 401 })
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key) return new Response('Missing SUPABASE_SERVICE_ROLE_KEY', { status: 500 })

    const result = await runAutomaticReminders(createClient(url, key))
    console.log('[cron:verification-reminders]', JSON.stringify(result))
    return Response.json({ ok: true, ...result })
}
