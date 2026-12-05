import 'server-only'
import { escapeHtml } from '@/lib/escapeHtml'
import { sendBrevoEmail, isBrevoConfigured } from '@/lib/brevo'
import { EMAIL_LOGO_LEFT, EMAIL_SITE_LINK } from '@/lib/emailBrand'

/** Client Supabase service_role (typage lâche pour éviter TS2589). */
type AnyClient = { from: (table: string) => any }

const SITE = 'https://www.mayombe-market.com'

/** Relances automatiques : jours après l'inscription (3 au maximum). */
export const AUTO_REMINDER_DAYS = [1, 3, 7] as const
/** Écart minimum entre deux e-mails au même vendeur (toutes relances confondues). */
const MIN_GAP_HOURS = 36
/** Garde-fou par passage du robot (offre Brevo gratuite : 300 e-mails / jour). */
const MAX_PER_RUN = 60

export interface WaitingVendor {
    id: string
    email: string | null
    first_name: string | null
    last_name: string | null
    shop_name: string | null
    store_name: string | null
    verification_status: string | null
    created_at: string
}

export interface ReminderRow {
    vendor_id: string
    reminder_number: number
    trigger: 'auto' | 'manual'
    status: 'sent' | 'failed'
    provider_message_id: string | null
    error: string | null
    sent_at: string
}

function displayName(v: WaitingVendor): string {
    return (v.first_name || '').trim() || (v.shop_name || v.store_name || '').trim() || 'cher vendeur'
}

function shopName(v: WaitingVendor): string {
    return (v.shop_name || v.store_name || '').trim()
}

export function reminderEmail(v: WaitingVendor, number: number): { subject: string; html: string } {
    const name = escapeHtml(displayName(v))
    const shop = shopName(v)
    const rejected = v.verification_status === 'rejected'
    const subject = rejected
        ? 'Renvoyez vos pièces pour activer votre boutique Mayombe Market'
        : number >= 3
            ? 'Dernier rappel : votre boutique Mayombe Market attend votre vérification'
            : 'Terminez la vérification de votre boutique sur Mayombe Market'

    const intro = rejected
        ? `Votre précédente demande de vérification n'a pas pu être acceptée. Envoyez une nouvelle photo de votre pièce pour activer votre boutique${shop ? ` <b>${escapeHtml(shop)}</b>` : ''}.`
        : `Votre compte vendeur${shop ? ` <b>${escapeHtml(shop)}</b>` : ''} est bien créé, mais il manque encore votre pièce d'identité. Sans elle, vous ne pouvez pas publier vos produits.`

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    <div style="background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7">
      <div style="background:linear-gradient(135deg,#f97316,#f59e0b);padding:22px 24px;color:#fff">
        ${EMAIL_LOGO_LEFT}
        <div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;opacity:.9">Mayombe Market</div>
        <div style="font-size:20px;font-weight:800;margin-top:6px">Plus qu'une étape pour vendre</div>
      </div>
      <div style="padding:24px">
        <p style="margin:0 0 14px;font-size:15px">Bonjour ${name},</p>
        <p style="margin:0 0 18px;font-size:15px;line-height:1.6">${intro}</p>
        <p style="margin:0 0 8px;font-size:14px;font-weight:700">C'est rapide, depuis votre téléphone :</p>
        <ol style="margin:0 0 20px;padding-left:20px;font-size:14px;line-height:1.7">
          <li>Connectez-vous à votre compte</li>
          <li>Ouvrez <b>Vérification</b> dans votre espace vendeur</li>
          <li>Prenez en photo votre pièce d'identité (CNI, passeport ou NIU) et envoyez</li>
        </ol>
        <div style="text-align:center;margin:24px 0">
          <a href="${SITE}/vendor/verification" style="display:inline-block;background:#f97316;color:#fff;text-decoration:none;font-weight:800;font-size:15px;padding:14px 26px;border-radius:12px">Terminer ma vérification</a>
        </div>
        <p style="margin:0 0 6px;font-size:13px;color:#475569;line-height:1.6">Nous validons votre dossier sous 24 à 48 h. Vous pourrez ensuite publier vos produits gratuitement.</p>
        <p style="margin:0;font-size:13px;color:#475569;line-height:1.6">Besoin d'aide ? WhatsApp <a href="https://wa.me/242064488244" style="color:#16a34a;font-weight:700">+242 06 448 82 44</a> ou répondez simplement à cet e-mail.</p>
      </div>
    </div>
    <p style="text-align:center;font-size:11px;color:#94a3b8;margin:14px 0 0">Vous recevez cet e-mail car vous avez créé un compte vendeur sur ${EMAIL_SITE_LINK}.</p>
  </div>
</body></html>`
    return { subject, html }
}

/** Vendeurs bloqués : compte vendeur, ni vérifié ni en attente, aucune demande en cours, pas suspendu. */
export async function getWaitingVendors(client: AnyClient): Promise<WaitingVendor[]> {
    const [{ data: vendors }, { data: pending }] = await Promise.all([
        client
            .from('profiles')
            .select('id, email, first_name, last_name, shop_name, store_name, verification_status, created_at, is_suspended')
            .eq('role', 'vendor')
            .or('verification_status.is.null,verification_status.neq.verified')
            .order('created_at', { ascending: false }),
        client.from('vendor_verifications').select('vendor_id').eq('status', 'pending'),
    ])
    const withRequest = new Set(((pending || []) as { vendor_id: string }[]).map(p => p.vendor_id))
    return ((vendors || []) as (WaitingVendor & { is_suspended?: boolean })[])
        // Statut « pending » sans demande réelle = bloqué en route (cas déjà vu) : on le relance aussi
        .filter(v => !withRequest.has(v.id) && !v.is_suspended)
}

export async function getReminderHistory(client: AnyClient, vendorIds: string[]): Promise<ReminderRow[] | null> {
    if (vendorIds.length === 0) return []
    const { data, error } = await client
        .from('vendor_verification_reminders')
        .select('vendor_id, reminder_number, trigger, status, provider_message_id, error, sent_at')
        .in('vendor_id', vendorIds)
        .order('sent_at', { ascending: false })
    if (error) return null // table absente (migration non appliquée)
    return (data || []) as ReminderRow[]
}

/** Envoie une relance et l'inscrit au journal. */
export async function sendVerificationReminder(
    client: AnyClient,
    vendor: WaitingVendor,
    opts: { number: number; trigger: 'auto' | 'manual'; sentBy?: string | null },
): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
    const email = (vendor.email || '').trim()
    if (!email || !email.includes('@')) return { ok: false, error: 'Pas d’adresse e-mail pour ce vendeur' }

    const { subject, html } = reminderEmail(vendor, opts.number)
    const res = await sendBrevoEmail({
        to: { email, name: displayName(vendor) },
        subject,
        html,
        tags: ['relance-verification', opts.trigger],
    })

    const row = {
        vendor_id: vendor.id,
        email,
        reminder_number: opts.number,
        trigger: opts.trigger,
        status: 'messageId' in res ? 'sent' : 'failed',
        provider: 'brevo',
        provider_message_id: 'messageId' in res ? res.messageId : null,
        error: 'error' in res ? res.error.slice(0, 500) : null,
        sent_by: opts.sentBy ?? null,
    }
    const { error: logError } = await client.from('vendor_verification_reminders').insert(row)
    if (logError) console.error('[relance-verification] journal:', logError.message)

    return 'messageId' in res ? { ok: true, messageId: res.messageId } : { ok: false, error: res.error }
}

function daysSince(iso: string, now: number): number {
    return (now - new Date(iso).getTime()) / 86_400_000
}

/** Passage quotidien du robot : envoie les relances dues. */
export async function runAutomaticReminders(client: AnyClient): Promise<{
    skipped?: string
    considered: number
    sent: number
    failed: number
}> {
    if (!isBrevoConfigured()) return { skipped: 'BREVO_API_KEY absente', considered: 0, sent: 0, failed: 0 }

    const vendors = await getWaitingVendors(client)
    const history = await getReminderHistory(client, vendors.map(v => v.id))
    if (history === null) return { skipped: 'table vendor_verification_reminders absente', considered: 0, sent: 0, failed: 0 }

    const now = Date.now()
    let sent = 0
    let failed = 0

    for (const vendor of vendors) {
        if (sent + failed >= MAX_PER_RUN) break
        if (!vendor.email) continue

        const mine = history.filter(h => h.vendor_id === vendor.id)
        const autoSent = mine.filter(h => h.trigger === 'auto' && h.status === 'sent').length
        if (autoSent >= AUTO_REMINDER_DAYS.length) continue

        const last = mine[0]
        if (last && (now - new Date(last.sent_at).getTime()) / 3_600_000 < MIN_GAP_HOURS) continue
        if (daysSince(vendor.created_at, now) < AUTO_REMINDER_DAYS[autoSent]) continue

        const r = await sendVerificationReminder(client, vendor, { number: autoSent + 1, trigger: 'auto' })
        if (r.ok) sent++
        else failed++
    }

    return { considered: vendors.length, sent, failed }
}
