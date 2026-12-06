import 'server-only'
import { escapeHtml } from '@/lib/escapeHtml'
import { isBrevoConfigured } from '@/lib/brevo'
import {
    SITE,
    adminFooter,
    button,
    firstNameOf,
    formatFcfa,
    getAdminRecipients,
    helpLine,
    infoRow,
    layout,
    sendAndLog,
    shopOf,
    vendorFooter,
    type VendorProfileLite,
} from '@/lib/vendorLifecycleEmails'
import { isFreeAd } from '@/lib/adCampaignPricing'

/**
 * E-mails des publicités vendeurs (Brevo, journal vendor_email_log) :
 *  - ad_paid_admin       : alerte admin quand une pub payée attend sa validation
 *  - ad_pending_reminder : rappel admin chaque matin si une pub payée attend depuis plus de 24 h
 *  - ad_approved / ad_rejected : e-mail au vendeur après la décision de l'admin
 */

type AnyClient = { from: (table: string) => any }

/** Une pub payée qui attend depuis plus longtemps déclenche le rappel du matin. */
const PENDING_REMINDER_AFTER_HOURS = 24

export interface AdCampaignLite {
    id: string
    seller_id: string
    image_url: string | null
    title: string | null
    placement: string
    duration_days: number
    price_fcfa: number | null
    status: string
    payment_method: string | null
    transaction_id: string | null
    paid_at: string | null
    start_date: string | null
    end_date: string | null
    reject_reason: string | null
    created_at: string
}

const CAMPAIGN_SELECT =
    'id, seller_id, image_url, title, placement, duration_days, price_fcfa, status, payment_method, transaction_id, paid_at, start_date, end_date, reject_reason, created_at'
const SELLER_SELECT = 'id, email, first_name, last_name, shop_name, store_name, phone, whatsapp_number, city, vendor_type, created_at'

export function placementLabel(p: string): string {
    return p === 'hero' ? 'Grande bannière (accueil)' : 'Tuile (grille produits)'
}

/** Montant affiché : « Offerte (valeur …) » pour une pub gratuite. */
function amountLabel(c: AdCampaignLite): string {
    const value = formatFcfa(Number(c.price_fcfa) || 0)
    return isFreeAd(c) ? `Offerte (valeur ${value})` : value
}

function operatorLabel(m: string | null): string {
    return m === 'airtel_money' ? 'Airtel Money' : m === 'mobile_money' ? 'MTN Mobile Money' : '—'
}

function dateFr(iso: string | null, withTime = false): string {
    if (!iso) return '—'
    return new Date(iso).toLocaleString('fr-FR', {
        day: 'numeric', month: 'long', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}), timeZone: 'Africa/Brazzaville',
    })
}

function adImage(url: string | null): string {
    if (!url || !/^https:\/\//.test(url)) return ''
    return `<img src="${escapeHtml(url)}" alt="Visuel de la publicité" width="512" style="display:block;width:100%;max-width:512px;height:auto;border-radius:12px;border:1px solid #e2e8f0;margin:0 0 16px">`
}

/* ───────────────────────────── Modèles ───────────────────────────── */

export function adPaidAdminEmail(c: AdCampaignLite, v: VendorProfileLite | null): { subject: string; html: string } {
    const shop = v ? shopOf(v) || firstNameOf(v) : 'Vendeur'
    const free = isFreeAd(c)
    const intro = free
        ? 'Un vendeur demande une publicité <b>offerte</b> (aucun paiement à vérifier). Regardez l’image puis validez-la pour la mettre en ligne.'
        : 'Un vendeur a payé une publicité. Vérifiez le paiement sur votre téléphone puis validez-la pour la mettre en ligne.'
    const body = `
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">${intro}</p>
      ${adImage(c.image_url)}
      <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;margin-bottom:18px">
        ${infoRow('Boutique', escapeHtml(shop))}
        ${c.title ? infoRow('Titre', escapeHtml(c.title)) : ''}
        ${infoRow('Emplacement', escapeHtml(placementLabel(c.placement)))}
        ${infoRow('Durée', `${Number(c.duration_days)} jours`)}
        ${infoRow('Montant', escapeHtml(amountLabel(c)))}
        ${free ? '' : infoRow('Opérateur', escapeHtml(operatorLabel(c.payment_method)))}
        ${free ? '' : infoRow('Code transaction', escapeHtml(c.transaction_id || '—'))}
        ${infoRow(free ? 'Demandée le' : 'Payé le', escapeHtml(dateFr(c.paid_at || c.created_at, true)))}
        ${c.start_date ? infoRow('Début souhaité', escapeHtml(dateFr(c.start_date))) : ''}
      </table>
      <div style="text-align:center">${button(`${SITE}/admin/ads`, 'Valider la pub')}</div>
      <p style="margin:18px 0 0;font-size:13px;color:#475569;line-height:1.6">${free ? 'Si l’image ne convient pas, refusez la pub en indiquant le motif' : 'Si le paiement n\'est pas arrivé, refusez la pub en indiquant le motif'} : le vendeur sera prévenu par e-mail.</p>`
    return {
        subject: free
            ? `Pub offerte à valider : ${shop}`
            : `Pub payée à valider : ${shop} — ${formatFcfa(Number(c.price_fcfa) || 0)}`,
        html: layout({ badge: 'Mayombe Market · Admin', title: 'Une publicité attend votre validation', body, footer: adminFooter }),
    }
}

export function adPendingReminderEmail(items: { campaign: AdCampaignLite; vendor: VendorProfileLite | null }[], now: number): { subject: string; html: string } {
    const rows = items.map(({ campaign: c, vendor: v }) => {
        const shop = v ? shopOf(v) || firstNameOf(v) : 'Vendeur'
        const hours = Math.floor((now - new Date(c.paid_at || c.created_at).getTime()) / 3_600_000)
        const wait = hours >= 48 ? `${Math.floor(hours / 24)} jours` : `${hours} h`
        return `<tr>
          <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:14px"><b>${escapeHtml(shop)}</b><br><span style="font-size:12px;color:#64748b">${escapeHtml(placementLabel(c.placement))} · ${Number(c.duration_days)} j · ${escapeHtml(amountLabel(c))}${isFreeAd(c) ? '' : ` · ${escapeHtml(operatorLabel(c.payment_method))} ${escapeHtml(c.transaction_id || '')}`}</span></td>
          <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:13px;color:#b45309;font-weight:700;text-align:right;white-space:nowrap">attend depuis ${wait}</td>
        </tr>`
    }).join('')
    const n = items.length
    const body = `
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">${n > 1 ? `${n} publicités attendent` : 'Une publicité attend'} encore votre validation. Le vendeur attend sa mise en ligne : ne le faites pas trop attendre.</p>
      <table style="width:100%;border-collapse:collapse;margin-bottom:18px">${rows}</table>
      <div style="text-align:center">${button(`${SITE}/admin/ads`, 'Ouvrir les pubs')}</div>`
    return {
        subject: n > 1 ? `Rappel : ${n} pubs attendent votre validation` : 'Rappel : une pub attend votre validation',
        html: layout({ badge: 'Mayombe Market · Admin', title: 'Pubs en attente', body, footer: adminFooter }),
    }
}

export function adApprovedVendorEmail(c: AdCampaignLite, v: VendorProfileLite): { subject: string; html: string } {
    const body = `
      <p style="margin:0 0 14px;font-size:15px">Bonjour ${escapeHtml(firstNameOf(v))},</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">Bonne nouvelle : ${isFreeAd(c) ? 'votre publicité offerte' : 'votre paiement est confirmé et votre publicité'} est validée.</p>
      ${adImage(c.image_url)}
      <table style="width:100%;border-collapse:collapse;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;overflow:hidden;margin-bottom:18px">
        ${infoRow('Emplacement', escapeHtml(placementLabel(c.placement)))}
        ${infoRow('Diffusion', `du ${escapeHtml(dateFr(c.start_date))} au ${escapeHtml(dateFr(c.end_date))}`)}
        ${infoRow('Montant', escapeHtml(amountLabel(c)))}
      </table>
      <p style="margin:0 0 6px;font-size:13px;color:#475569;line-height:1.6"><b>Astuce :</b> pendant la diffusion, gardez votre téléphone à portée de main et répondez vite aux clients : c'est là que les ventes se font.</p>
      <div style="text-align:center;margin:20px 0 4px">${button(`${SITE}/vendor/ad-campaigns`, 'Voir ma publicité')}</div>
      ${helpLine}`
    return {
        subject: 'Votre publicité est validée sur Mayombe Market',
        html: layout({ badge: 'Mayombe Market', title: 'Publicité validée', body, footer: vendorFooter }),
    }
}

export function adRejectedVendorEmail(c: AdCampaignLite, v: VendorProfileLite): { subject: string; html: string } {
    const body = `
      <p style="margin:0 0 14px;font-size:15px">Bonjour ${escapeHtml(firstNameOf(v))},</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">Votre publicité (${escapeHtml(placementLabel(c.placement))}, ${Number(c.duration_days)} jours) n'a pas pu être validée.</p>
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:12px 14px;font-size:14px;line-height:1.6;margin-bottom:16px"><b>Motif :</b> ${escapeHtml(c.reject_reason || 'non précisé')}</div>
      <p style="margin:0 0 6px;font-size:13px;color:#475569;line-height:1.6">${isFreeAd(c) ? 'Vous pouvez proposer une nouvelle publicité offerte en tenant compte du motif. En cas de question, contactez-nous.' : `Si vous pensez qu'il s'agit d'une erreur, ou si votre paiement a bien été débité, contactez-nous avec votre code de transaction${c.transaction_id ? ` (<b>${escapeHtml(c.transaction_id)}</b>)` : ''} : nous vérifierons ensemble.`}</p>
      <div style="text-align:center;margin:20px 0 4px">${button(`${SITE}/vendor/ad-campaigns`, 'Voir mes publicités')}</div>
      ${helpLine}`
    return {
        subject: 'Votre publicité n’a pas pu être validée',
        html: layout({ badge: 'Mayombe Market', title: 'Publicité refusée', body, footer: vendorFooter }),
    }
}

/* ───────────────────────────── Chargement ───────────────────────────── */

export async function loadCampaign(client: AnyClient, campaignId: string): Promise<{ campaign: AdCampaignLite; vendor: VendorProfileLite | null } | null> {
    const { data: c } = await client.from('vendor_ad_campaigns').select(CAMPAIGN_SELECT).eq('id', campaignId).maybeSingle()
    if (!c) return null
    const { data: v } = await client.from('profiles').select(SELLER_SELECT).eq('id', c.seller_id).maybeSingle()
    return { campaign: c as AdCampaignLite, vendor: (v as VendorProfileLite) || null }
}

async function alreadySent(client: AnyClient, kind: string, refId: string): Promise<boolean | null> {
    const { data, error } = await client
        .from('vendor_email_log')
        .select('id')
        .eq('kind', kind)
        .eq('ref_id', refId)
        .eq('status', 'sent')
        .neq('trigger', 'preview')
        .limit(1)
    if (error) return null // migration non appliquée
    return (data || []).length > 0
}

/* ───────────────────────────── Envois ───────────────────────────── */

/** Alerte admin : une pub payée attend sa validation (une seule fois par campagne). */
export async function notifyAdPaid(client: AnyClient, campaignId: string): Promise<void> {
    if (!isBrevoConfigured()) return
    const loaded = await loadCampaign(client, campaignId)
    if (!loaded || loaded.campaign.status !== 'pending_review') return
    const sent = await alreadySent(client, 'ad_paid_admin', campaignId)
    if (sent !== false) return

    const recipients = await getAdminRecipients(client, loaded.vendor?.city ?? null)
    const { subject, html } = adPaidAdminEmail(loaded.campaign, loaded.vendor)
    for (const to of recipients) {
        await sendAndLog(client, {
            kind: 'ad_paid_admin', vendorId: loaded.campaign.seller_id, to, subject, html, refId: campaignId, trigger: 'auto',
        })
    }
}

/** E-mail au vendeur après la décision de l'admin (une seule fois par campagne et par décision). */
export async function notifyAdDecision(client: AnyClient, campaignId: string, decision: 'approved' | 'rejected'): Promise<void> {
    if (!isBrevoConfigured()) return
    const loaded = await loadCampaign(client, campaignId)
    if (!loaded?.vendor?.email) return
    const expected = decision === 'approved' ? 'active' : 'rejected'
    if (loaded.campaign.status !== expected) return
    const kind = decision === 'approved' ? 'ad_approved' : 'ad_rejected'
    const sent = await alreadySent(client, kind, campaignId)
    if (sent !== false) return

    const { subject, html } = decision === 'approved'
        ? adApprovedVendorEmail(loaded.campaign, loaded.vendor)
        : adRejectedVendorEmail(loaded.campaign, loaded.vendor)
    await sendAndLog(client, {
        kind, vendorId: loaded.vendor.id, to: loaded.vendor.email, toName: firstNameOf(loaded.vendor),
        subject, html, refId: campaignId, trigger: 'auto',
    })
}

/** Pubs payées qui attendent depuis plus de 24 h. */
export async function getStalePendingAds(client: AnyClient, now: number): Promise<{ campaign: AdCampaignLite; vendor: VendorProfileLite | null }[]> {
    const { data } = await client.from('vendor_ad_campaigns').select(CAMPAIGN_SELECT).eq('status', 'pending_review')
    const stale = ((data || []) as AdCampaignLite[]).filter(c =>
        now - new Date(c.paid_at || c.created_at).getTime() >= PENDING_REMINDER_AFTER_HOURS * 3_600_000)
    if (stale.length === 0) return []
    const { data: sellers } = await client.from('profiles').select(SELLER_SELECT).in('id', [...new Set(stale.map(c => c.seller_id))])
    const byId = new Map(((sellers || []) as VendorProfileLite[]).map(s => [s.id, s]))
    return stale.map(c => ({ campaign: c, vendor: byId.get(c.seller_id) || null }))
}

/** Rappel du matin : un seul e-mail par admin listant toutes les pubs payées en attente depuis plus de 24 h. */
export async function runAdPendingReminders(client: AnyClient, opts: { dryRun?: boolean; now?: number } = {}): Promise<{
    planned: string[]
    sent: number
    failed: number
    skipped?: string
}> {
    const now = opts.now ?? Date.now()
    const items = await getStalePendingAds(client, now)
    const planned = items.map(({ campaign: c, vendor: v }) =>
        `${v ? shopOf(v) || firstNameOf(v) : 'Vendeur'} — ${placementLabel(c.placement)}, ${formatFcfa(Number(c.price_fcfa) || 0)}`)
    if (items.length === 0 || opts.dryRun) return { planned, sent: 0, failed: 0 }
    if (!isBrevoConfigured()) return { planned, sent: 0, failed: 0, skipped: 'BREVO_API_KEY absente' }

    // Pas plus d'un rappel par jour (le robot passe une fois par jour, garde-fou en cas de relance manuelle)
    const { data: recent, error } = await client
        .from('vendor_email_log')
        .select('id')
        .eq('kind', 'ad_pending_reminder')
        .eq('status', 'sent')
        .neq('trigger', 'preview')
        .gte('sent_at', new Date(now - 20 * 3_600_000).toISOString())
        .limit(1)
    if (error) return { planned, sent: 0, failed: 0, skipped: 'migration pubs non appliquée' }
    if ((recent || []).length > 0) return { planned, sent: 0, failed: 0, skipped: 'rappel déjà envoyé aujourd’hui' }

    const { subject, html } = adPendingReminderEmail(items, now)
    let sent = 0
    let failed = 0
    for (const to of await getAdminRecipients(client)) {
        const r = await sendAndLog(client, {
            kind: 'ad_pending_reminder', vendorId: null, to, subject, html,
            refId: items.map(i => i.campaign.id).join(',').slice(0, 500), trigger: 'auto',
        })
        if (r.ok) sent++
        else failed++
    }
    return { planned, sent, failed }
}

/** Dernière campagne (tout statut) — pour les e-mails d'exemple de l'admin. */
export async function latestCampaignForPreview(client: AnyClient): Promise<{ campaign: AdCampaignLite; vendor: VendorProfileLite | null } | null> {
    const { data } = await client.from('vendor_ad_campaigns').select('id').order('created_at', { ascending: false }).limit(1)
    const id = (data || [])[0]?.id
    return id ? loadCampaign(client, id) : null
}

