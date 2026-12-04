import 'server-only'

/**
 * Envoi d'e-mails via l'API transactionnelle Brevo (https://api.brevo.com/v3).
 * Clé : variable d'environnement BREVO_API_KEY (Vercel). Sans clé, rien n'est envoyé.
 */

const API = 'https://api.brevo.com/v3'

export const BREVO_SENDER = { name: 'Mayombe Market', email: 'noreply@mayombe-market.com' }
export const BREVO_REPLY_TO = { name: 'Mayombe Market', email: 'mayombemarket@gmail.com' }

export function isBrevoConfigured(): boolean {
    return !!process.env.BREVO_API_KEY && process.env.NEXT_PUBLIC_STAGING_MODE !== 'true'
}

export async function sendBrevoEmail(input: {
    to: { email: string; name?: string }
    subject: string
    html: string
    tags?: string[]
}): Promise<{ messageId: string } | { error: string }> {
    const key = process.env.BREVO_API_KEY
    if (!key) return { error: 'BREVO_API_KEY manquante' }
    if (process.env.NEXT_PUBLIC_STAGING_MODE === 'true') return { error: 'Envoi désactivé en staging' }

    try {
        const res = await fetch(`${API}/smtp/email`, {
            method: 'POST',
            headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
                sender: BREVO_SENDER,
                replyTo: BREVO_REPLY_TO,
                to: [input.to.name ? input.to : { email: input.to.email }],
                subject: input.subject,
                htmlContent: input.html,
                tags: input.tags,
            }),
            signal: AbortSignal.timeout(15_000),
        })
        const body = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string; code?: string }
        if (!res.ok || !body.messageId) {
            return { error: body.message || body.code || `Brevo HTTP ${res.status}` }
        }
        return { messageId: body.messageId }
    } catch (err) {
        return { error: err instanceof Error ? err.message : 'Erreur réseau Brevo' }
    }
}

export type BrevoDeliveryState = 'sent' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'blocked' | 'spam' | 'unknown'

const RANK: Record<BrevoDeliveryState, number> = {
    unknown: 0, sent: 1, delivered: 2, opened: 3, clicked: 4, spam: 5, blocked: 5, bounced: 5,
}

/** État le plus avancé connu d'un e-mail (via le journal d'événements Brevo). */
export async function getBrevoDeliveryState(messageId: string): Promise<BrevoDeliveryState> {
    const key = process.env.BREVO_API_KEY
    if (!key || !messageId) return 'unknown'
    try {
        const url = `${API}/smtp/statistics/events?messageId=${encodeURIComponent(messageId)}&limit=50`
        const res = await fetch(url, {
            headers: { 'api-key': key, accept: 'application/json' },
            signal: AbortSignal.timeout(6_000),
            cache: 'no-store',
        })
        if (!res.ok) return 'unknown'
        const body = (await res.json().catch(() => ({}))) as { events?: { event?: string }[] }
        let state: BrevoDeliveryState = 'sent'
        for (const e of body.events || []) {
            const ev = String(e.event || '').toLowerCase()
            const mapped: BrevoDeliveryState =
                ev === 'delivered' ? 'delivered'
                    : ev === 'opened' || ev === 'unique_opened' || ev === 'loadedbyproxy' ? 'opened'
                        : ev === 'clicks' || ev === 'clicked' ? 'clicked'
                            : ev === 'hardbounces' || ev === 'softbounces' || ev === 'invalid' || ev === 'error' ? 'bounced'
                                : ev === 'blocked' ? 'blocked'
                                    : ev === 'spam' ? 'spam'
                                        : 'sent'
            if (RANK[mapped] > RANK[state]) state = mapped
        }
        return state
    } catch {
        return 'unknown'
    }
}
