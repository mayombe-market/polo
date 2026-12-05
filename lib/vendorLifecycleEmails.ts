import 'server-only'
import { escapeHtml } from '@/lib/escapeHtml'
import { sendBrevoEmail, isBrevoConfigured } from '@/lib/brevo'
import { getAdminScopeFromProfileCity } from '@/lib/adminZone'
import { normalizeToServiceCityCode } from '@/lib/deliveryLocation'
import { getWaitingVendors } from '@/lib/verificationReminders'
import { EMAIL_LOGO_LEFT, EMAIL_SITE_LINK } from '@/lib/emailBrand'

/**
 * E-mails automatiques autour des vendeurs (envoyés par Brevo, journalisés dans vendor_email_log) :
 *  1. admin_new_vendor — alerte admin à chaque nouveau vendeur inscrit
 *  2. first_product    — « Publiez votre premier produit » (vendeur vérifié, 0 produit en ligne)
 *  3. weekly_vendor / weekly_admin — résumé du lundi
 */

/** Client Supabase service_role (typage lâche pour éviter TS2589). */
type AnyClient = { from: (table: string) => any }

export type VendorEmailKind =
    | 'admin_new_vendor' | 'first_product' | 'weekly_vendor' | 'weekly_admin'
    | 'ad_paid_admin' | 'ad_pending_reminder' | 'ad_approved' | 'ad_rejected'
export type VendorEmailTrigger = 'auto' | 'signup' | 'preview'

export const SITE = 'https://www.mayombe-market.com'
const WHATSAPP = { label: '+242 06 448 82 44', link: 'https://wa.me/242064488244' }

/** « Publiez votre premier produit » : jours après la validation (2 e-mails au maximum). */
export const FIRST_PRODUCT_DAYS = [2, 7] as const
/** Rattrapage de l'alerte « nouveau vendeur » si l'envoi à l'inscription a échoué. */
const NEW_VENDOR_CATCHUP_DAYS = 3
/** Garde-fou par passage du robot (offre Brevo gratuite : 300 e-mails / jour). */
const MAX_PER_RUN = 80

const DAY = 86_400_000
const CONGO_OFFSET_MS = 3_600_000 // Brazzaville = UTC+1, sans heure d'été

/* ───────────────────────────── Utilitaires ───────────────────────────── */

export function formatFcfa(n: number): string {
    return `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`
}

function plural(n: number, one: string, many: string): string {
    return `${n} ${n > 1 ? many : one}`
}

/** Lundi (heure du Congo) de la semaine en cours, au format AAAA-MM-JJ : identifiant du résumé hebdo. */
export function weekKey(now: number): string {
    const local = new Date(now + CONGO_OFFSET_MS)
    const back = (local.getUTCDay() + 6) % 7
    return new Date(local.getTime() - back * DAY).toISOString().slice(0, 10)
}

export function isMondayInCongo(now: number): boolean {
    return new Date(now + CONGO_OFFSET_MS).getUTCDay() === 1
}

function dateFr(ms: number): string {
    return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Africa/Brazzaville' })
}

/** Numéro au format international sans « + » (pour wa.me et tel:). */
export function internationalPhone(raw: string | null | undefined): string | null {
    let d = String(raw || '').replace(/\D/g, '')
    if (!d) return null
    if (d.startsWith('00')) d = d.slice(2)
    if (d.length === 9 && d.startsWith('0')) d = `242${d}`
    return d.length >= 9 ? d : null
}

export function layout(opts: { title: string; badge: string; body: string; footer: string }): string {
    return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    <div style="background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7">
      <div style="background:linear-gradient(135deg,#f97316,#f59e0b);padding:22px 24px;color:#fff">
        ${EMAIL_LOGO_LEFT}
        <div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;opacity:.9">${opts.badge}</div>
        <div style="font-size:20px;font-weight:800;margin-top:6px">${opts.title}</div>
      </div>
      <div style="padding:24px">${opts.body}</div>
    </div>
    <p style="text-align:center;font-size:11px;color:#94a3b8;margin:14px 0 0">${opts.footer}<br>${EMAIL_SITE_LINK}</p>
  </div>
</body></html>`
}

export function button(href: string, label: string, color = '#f97316'): string {
    return `<a href="${href}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:800;font-size:15px;padding:13px 22px;border-radius:12px;margin:4px">${label}</a>`
}

function statTile(value: string, label: string): string {
    return `<td style="width:50%;padding:6px"><div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:14px 12px;text-align:center">
      <div style="font-size:22px;font-weight:800;color:#0f172a">${value}</div>
      <div style="font-size:12px;color:#475569;margin-top:2px">${label}</div></div></td>`
}

export function infoRow(label: string, value: string): string {
    return `<tr><td style="padding:9px 12px;color:#64748b;font-size:12px;width:110px;border-bottom:1px solid #f1f5f9">${label}</td><td style="padding:9px 12px;font-size:14px;font-weight:700;border-bottom:1px solid #f1f5f9">${value}</td></tr>`
}

export const helpLine = `<p style="margin:18px 0 0;font-size:13px;color:#475569;line-height:1.6">Besoin d'aide ? WhatsApp <a href="${WHATSAPP.link}" style="color:#16a34a;font-weight:700">${WHATSAPP.label}</a> ou répondez simplement à cet e-mail.</p>`
export const vendorFooter = 'Vous recevez cet e-mail car vous avez une boutique sur mayombe-market.com.'
export const adminFooter = 'E-mail automatique — administration Mayombe Market.'

/* ───────────────────────────── Modèles d'e-mails ───────────────────────────── */

export interface VendorProfileLite {
    id: string
    email: string | null
    first_name: string | null
    last_name: string | null
    shop_name: string | null
    store_name: string | null
    phone: string | null
    whatsapp_number?: string | null
    city: string | null
    vendor_type?: string | null
    created_at: string
    vendor_terms_accepted_at?: string | null
}

export function shopOf(v: VendorProfileLite): string {
    return (v.shop_name || v.store_name || '').trim()
}

export function firstNameOf(v: VendorProfileLite): string {
    return (v.first_name || '').trim() || shopOf(v) || 'cher vendeur'
}

const VENDOR_TYPES: Record<string, string> = {
    marketplace: 'Marketplace', patisserie: 'Pâtisserie', restaurant: 'Restaurant', hotel: 'Hôtellerie', immobilier: 'Immobilier',
}

export function adminNewVendorEmail(v: VendorProfileLite): { subject: string; html: string } {
    const shop = shopOf(v) || 'Boutique sans nom'
    const fullName = [v.first_name, v.last_name].filter(Boolean).join(' ').trim() || '—'
    const phone = internationalPhone(v.whatsapp_number || v.phone)
    const signedAt = new Date(v.vendor_terms_accepted_at || v.created_at).getTime()
    const when = new Date(signedAt).toLocaleString('fr-FR', {
        day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Brazzaville',
    })

    const body = `
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6">Un nouveau vendeur vient de créer sa boutique. Un appel aujourd'hui l'aide à envoyer ses pièces et à publier ses premiers produits.</p>
      <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;margin-bottom:18px">
        ${infoRow('Boutique', escapeHtml(shop))}
        ${infoRow('Vendeur', escapeHtml(fullName))}
        ${infoRow('Téléphone', escapeHtml(v.phone || '—'))}
        ${infoRow('Ville', escapeHtml(v.city || '—'))}
        ${infoRow('Activité', escapeHtml(VENDOR_TYPES[v.vendor_type || ''] || 'Marketplace'))}
        ${infoRow('E-mail', escapeHtml(v.email || '—'))}
        ${infoRow('Inscrit le', escapeHtml(when))}
      </table>
      <div style="text-align:center">
        ${phone ? button(`tel:+${phone}`, 'Appeler', '#0f172a') : ''}
        ${phone ? button(`https://wa.me/${phone}`, 'WhatsApp', '#16a34a') : ''}
        ${button(`${SITE}/admin/verifications`, 'Voir dans l’admin')}
      </div>
      <p style="margin:18px 0 0;font-size:13px;color:#475569;line-height:1.6">S'il n'envoie pas ses pièces, il recevra automatiquement une relance par e-mail 1, 3 puis 7 jours après son inscription.</p>`

    return {
        subject: `Nouveau vendeur inscrit : ${shop}`,
        html: layout({ badge: 'Mayombe Market · Admin', title: 'Nouveau vendeur inscrit', body, footer: adminFooter }),
    }
}

export function firstProductEmail(v: VendorProfileLite, number: number): { subject: string; html: string } {
    const name = escapeHtml(firstNameOf(v))
    const shop = shopOf(v)
    const subject = number >= 2
        ? 'Vos clients vous attendent : ajoutez votre premier produit'
        : 'Votre boutique est validée : publiez votre premier produit'
    const intro = number >= 2
        ? `Votre boutique${shop ? ` <b>${escapeHtml(shop)}</b>` : ''} est prête, mais elle est encore vide. Les clients ne peuvent rien commander tant qu'aucun produit n'est en ligne.`
        : `Bonne nouvelle : votre boutique${shop ? ` <b>${escapeHtml(shop)}</b>` : ''} est validée. Il ne vous reste plus qu'à publier votre premier produit pour recevoir des commandes.`

    const body = `
      <p style="margin:0 0 14px;font-size:15px">Bonjour ${name},</p>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.6">${intro}</p>
      <p style="margin:0 0 8px;font-size:14px;font-weight:700">Ça prend 2 minutes, depuis votre téléphone :</p>
      <ol style="margin:0 0 18px;padding-left:20px;font-size:14px;line-height:1.7">
        <li>Ouvrez votre espace vendeur</li>
        <li>Touchez <b>Ajouter un produit</b></li>
        <li>Prenez une photo, indiquez le prix et publiez</li>
      </ol>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;padding:12px 14px;font-size:13px;line-height:1.6;margin-bottom:6px">
        <b>Astuce :</b> une photo nette à la lumière du jour et un prix clair font vendre beaucoup plus. Publiez au moins 3 produits pour que votre boutique inspire confiance.
      </div>
      <div style="text-align:center;margin:22px 0 4px">${button(`${SITE}/vendor/dashboard?tab=add`, 'Ajouter mon premier produit')}</div>
      ${helpLine}`

    return { subject, html: layout({ badge: 'Mayombe Market', title: 'Votre boutique attend ses produits', body, footer: vendorFooter }) }
}

export interface WeeklyVendorStats {
    productViews: number
    shopViews: number
    orders: number
    sales: number
    publishedProducts: number
    topProducts: { name: string; views: number }[]
}

export function weeklyVendorEmail(v: VendorProfileLite, s: WeeklyVendorStats, now: number): { subject: string; html: string } {
    const name = escapeHtml(firstNameOf(v))
    const shop = shopOf(v)
    const period = `du ${dateFr(now - 7 * DAY)} au ${dateFr(now - DAY)}`
    const views = s.productViews + s.shopViews

    const tip = s.orders > 0
        ? `Bravo pour ${plural(s.orders, 'commande', 'commandes')} cette semaine ! Confirmez vite les paiements et livrez à temps : les bons avis vous amèneront d'autres clients.`
        : views === 0
            ? `Personne n'a encore vu votre boutique cette semaine. Partagez le lien de votre boutique sur votre statut WhatsApp et dans vos groupes : c'est le moyen le plus rapide d'attirer vos premiers clients.`
            : `Des clients regardent vos produits mais n'ont pas encore commandé. Ajoutez de meilleures photos, une description claire, ou une petite promotion pour les décider.`

    const top = s.topProducts.length
        ? `<p style="margin:18px 0 6px;font-size:14px;font-weight:700">Vos produits les plus vus</p>
           <table style="width:100%;border-collapse:collapse">${s.topProducts.map((p, i) =>
                `<tr><td style="padding:7px 0;font-size:14px;border-bottom:1px solid #f1f5f9">${i + 1}. ${escapeHtml(p.name)}</td><td style="padding:7px 0;font-size:13px;color:#475569;text-align:right;border-bottom:1px solid #f1f5f9;white-space:nowrap">${plural(p.views, 'vue', 'vues')}</td></tr>`).join('')}</table>`
        : ''

    const body = `
      <p style="margin:0 0 14px;font-size:15px">Bonjour ${name},</p>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6">Voici le bilan de votre boutique${shop ? ` <b>${escapeHtml(shop)}</b>` : ''} ${period}.</p>
      <table style="width:100%;border-collapse:collapse;margin:0 -6px"><tr>
        ${statTile(String(s.productViews), 'vues de vos produits')}
        ${statTile(String(s.shopViews), 'visites de la boutique')}
      </tr><tr>
        ${statTile(String(s.orders), s.orders > 1 ? 'commandes' : 'commande')}
        ${statTile(formatFcfa(s.sales), 'de ventes confirmées')}
      </tr></table>
      ${top}
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;font-size:13px;line-height:1.6;margin-top:18px">${tip}</div>
      <div style="text-align:center;margin:22px 0 4px">
        ${button(`${SITE}/vendor/dashboard?tab=stats`, 'Voir mes statistiques')}
        ${button(`${SITE}/seller/${v.id}`, 'Voir ma boutique', '#0f172a')}
      </div>
      <p style="margin:12px 0 0;font-size:12px;color:#64748b;text-align:center">${plural(s.publishedProducts, 'produit en ligne', 'produits en ligne')} · Ouvrez votre boutique et partagez son lien sur WhatsApp</p>
      ${helpLine}`

    return {
        subject: `Votre semaine sur Mayombe Market : ${plural(views, 'vue', 'vues')}, ${plural(s.orders, 'commande', 'commandes')}`,
        html: layout({ badge: 'Mayombe Market · Résumé de la semaine', title: 'Votre semaine en chiffres', body, footer: vendorFooter }),
    }
}

export interface WeeklyAdminStats {
    newVendors: number
    newBuyers: number
    approvedVendors: number
    pendingVerifications: number
    waitingVendors: number
    orders: number
    gmv: number
    productViews: number
    newProducts: number
    vendorsWithoutProduct: number
    topVendors: { name: string; views: number; orders: number }[]
}

export function weeklyAdminEmail(s: WeeklyAdminStats, now: number): { subject: string; html: string } {
    const period = `du ${dateFr(now - 7 * DAY)} au ${dateFr(now - DAY)}`
    const top = s.topVendors.length
        ? `<p style="margin:18px 0 6px;font-size:14px;font-weight:700">Boutiques les plus vues</p>
           <table style="width:100%;border-collapse:collapse">${s.topVendors.map((t, i) =>
                `<tr><td style="padding:7px 0;font-size:14px;border-bottom:1px solid #f1f5f9">${i + 1}. ${escapeHtml(t.name)}</td><td style="padding:7px 0;font-size:13px;color:#475569;text-align:right;border-bottom:1px solid #f1f5f9;white-space:nowrap">${plural(t.views, 'vue', 'vues')} · ${plural(t.orders, 'cde', 'cdes')}</td></tr>`).join('')}</table>`
        : ''

    const todo: string[] = []
    if (s.pendingVerifications > 0) todo.push(`${plural(s.pendingVerifications, 'dossier de vérification', 'dossiers de vérification')} à examiner`)
    if (s.waitingVendors > 0) todo.push(`${plural(s.waitingVendors, 'vendeur bloqué', 'vendeurs bloqués')} sans pièces (relancés automatiquement)`)
    if (s.vendorsWithoutProduct > 0) todo.push(`${plural(s.vendorsWithoutProduct, 'vendeur vérifié', 'vendeurs vérifiés')} sans aucun produit en ligne`)

    const body = `
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6">Bilan de Mayombe Market ${period}.</p>
      <table style="width:100%;border-collapse:collapse;margin:0 -6px"><tr>
        ${statTile(String(s.orders), s.orders > 1 ? 'commandes confirmées' : 'commande confirmée')}
        ${statTile(formatFcfa(s.gmv), 'de ventes')}
      </tr><tr>
        ${statTile(String(s.newVendors), s.newVendors > 1 ? 'nouveaux vendeurs' : 'nouveau vendeur')}
        ${statTile(String(s.newBuyers), s.newBuyers > 1 ? 'nouveaux clients' : 'nouveau client')}
      </tr><tr>
        ${statTile(String(s.productViews), 'vues de produits')}
        ${statTile(String(s.newProducts), s.newProducts > 1 ? 'nouveaux produits' : 'nouveau produit')}
      </tr></table>
      <p style="margin:14px 0 0;font-size:13px;color:#475569">${plural(s.approvedVendors, 'vendeur validé', 'vendeurs validés')} cette semaine.</p>
      ${top}
      ${todo.length ? `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;padding:12px 14px;font-size:13px;line-height:1.7;margin-top:18px"><b>À faire</b><br>• ${todo.join('<br>• ')}</div>` : ''}
      <div style="text-align:center;margin:22px 0 4px">
        ${button(`${SITE}/admin`, 'Ouvrir l’admin')}
        ${s.pendingVerifications > 0 ? button(`${SITE}/admin/verifications`, 'Vérifications', '#0f172a') : ''}
      </div>`

    return {
        subject: `Mayombe Market — semaine : ${plural(s.orders, 'commande', 'commandes')}, ${plural(s.newVendors, 'nouveau vendeur', 'nouveaux vendeurs')}`,
        html: layout({ badge: 'Mayombe Market · Admin', title: 'Résumé de la semaine', body, footer: adminFooter }),
    }
}

/* ───────────────────────────── Journal ───────────────────────────── */

export interface VendorEmailLogRow {
    id?: string
    kind: VendorEmailKind
    vendor_id: string | null
    email: string
    period: string | null
    trigger: VendorEmailTrigger
    status: 'sent' | 'failed'
    provider_message_id: string | null
    error: string | null
    sent_at: string
}

/** Lignes du journal (sans les exemples envoyés à l'admin). null = table absente (migration non appliquée). */
export async function getEmailLog(client: AnyClient, kinds: VendorEmailKind[], sinceIso?: string): Promise<VendorEmailLogRow[] | null> {
    let q = client
        .from('vendor_email_log')
        .select('kind, vendor_id, email, period, trigger, status, provider_message_id, error, sent_at')
        .in('kind', kinds)
        .neq('trigger', 'preview')
        .order('sent_at', { ascending: false })
        .limit(2000)
    if (sinceIso) q = q.gte('sent_at', sinceIso)
    const { data, error } = await q
    if (error) return null
    return (data || []) as VendorEmailLogRow[]
}

export async function sendAndLog(
    client: AnyClient,
    input: {
        kind: VendorEmailKind
        vendorId: string | null
        to: string
        toName?: string
        subject: string
        html: string
        period?: string | null
        /** Identifiant lié (ex. campagne pub) — colonne ref_id (migration pubs) */
        refId?: string | null
        trigger: VendorEmailTrigger
    },
): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
    const res = await sendBrevoEmail({
        to: { email: input.to, name: input.toName },
        subject: input.subject,
        html: input.html,
        tags: [input.kind, input.trigger],
    })
    const { error: logError } = await client.from('vendor_email_log').insert({
        kind: input.kind,
        vendor_id: input.vendorId,
        email: input.to,
        period: input.period ?? null,
        trigger: input.trigger,
        status: 'messageId' in res ? 'sent' : 'failed',
        provider: 'brevo',
        provider_message_id: 'messageId' in res ? res.messageId : null,
        error: 'error' in res ? res.error.slice(0, 500) : null,
        ...(input.refId ? { ref_id: input.refId } : {}),
    })
    if (logError) console.error('[vendor-emails] journal:', logError.message)
    return 'messageId' in res ? { ok: true, messageId: res.messageId } : { ok: false, error: res.error }
}

/* ───────────────────────────── Destinataires admin ───────────────────────────── */

/**
 * Adresses admin : super-admins (toutes zones) + admins de la zone du vendeur (si fournie)
 * + ADMIN_NOTIFICATION_EMAIL. Sans ville, seuls les super-admins et l'adresse d'environnement.
 */
export async function getAdminRecipients(client: AnyClient, vendorCity?: string | null): Promise<string[]> {
    const { data } = await client.from('profiles').select('email, city').eq('role', 'admin')
    const zone = vendorCity !== undefined ? normalizeToServiceCityCode(vendorCity) : null
    const out = new Set<string>()
    for (const a of (data || []) as { email: string | null; city: string | null }[]) {
        const email = (a.email || '').trim().toLowerCase()
        if (!email.includes('@')) continue
        const scope = getAdminScopeFromProfileCity(a.city)
        if (scope === 'all' || (zone !== null && scope === zone)) out.add(email)
    }
    const env = (process.env.ADMIN_NOTIFICATION_EMAIL || '').trim().toLowerCase()
    if (env.includes('@')) out.add(env)
    return [...out]
}

/* ───────────────────────────── 1. Nouveau vendeur ───────────────────────────── */

const VENDOR_SELECT =
    'id, email, first_name, last_name, shop_name, store_name, phone, whatsapp_number, city, vendor_type, created_at, vendor_terms_accepted_at, verification_status, is_suspended'

/** Envoie l'alerte « nouveau vendeur » aux admins, une seule fois par vendeur. */
export async function sendNewVendorAlert(
    client: AnyClient,
    vendor: VendorProfileLite,
    trigger: 'signup' | 'auto',
): Promise<{ sent: number; failed: number; skipped?: string }> {
    const { data: already, error } = await client
        .from('vendor_email_log')
        .select('id')
        .eq('kind', 'admin_new_vendor')
        .eq('vendor_id', vendor.id)
        .eq('status', 'sent')
        .neq('trigger', 'preview')
        .limit(1)
    if (error) return { sent: 0, failed: 0, skipped: 'table vendor_email_log absente' }
    if (already && already.length > 0) return { sent: 0, failed: 0, skipped: 'déjà signalé' }

    const recipients = await getAdminRecipients(client, vendor.city)
    if (recipients.length === 0) return { sent: 0, failed: 0, skipped: 'aucune adresse admin' }

    const { subject, html } = adminNewVendorEmail(vendor)
    let sent = 0
    let failed = 0
    for (const to of recipients) {
        const r = await sendAndLog(client, { kind: 'admin_new_vendor', vendorId: vendor.id, to, subject, html, trigger })
        if (r.ok) sent++
        else failed++
    }
    return { sent, failed }
}

/* ───────────────────────────── 2. Premier produit ───────────────────────────── */

export interface FirstProductCandidate {
    vendor: VendorProfileLite
    verifiedAt: number
    number: number
}

/** Vendeurs vérifiés sans aucun produit en ligne (les brouillons ne comptent pas ; is_published n'est pas utilisé par le site), et la relance qui leur est due aujourd'hui. */
export async function getFirstProductDue(client: AnyClient, log: VendorEmailLogRow[], now: number): Promise<{
    due: FirstProductCandidate[]
    withoutProduct: number
}> {
    const { data: vendors } = await client
        .from('profiles')
        .select(VENDOR_SELECT)
        .eq('role', 'vendor')
        .eq('verification_status', 'verified')
    const list = ((vendors || []) as (VendorProfileLite & { is_suspended?: boolean })[]).filter(v => !v.is_suspended)
    if (list.length === 0) return { due: [], withoutProduct: 0 }
    const ids = list.map(v => v.id)

    const [{ data: products }, { data: approvals }] = await Promise.all([
        client.from('products').select('seller_id, is_draft').in('seller_id', ids),
        client.from('vendor_verifications').select('vendor_id, reviewed_at, updated_at').eq('status', 'approved').in('vendor_id', ids),
    ])
    const withProduct = new Set(
        ((products || []) as { seller_id: string; is_draft: boolean | null }[])
            .filter(p => p.is_draft !== true)
            .map(p => p.seller_id),
    )
    const verifiedAt = new Map<string, number>()
    for (const a of (approvals || []) as { vendor_id: string; reviewed_at: string | null; updated_at: string | null }[]) {
        const t = new Date(a.reviewed_at || a.updated_at || 0).getTime()
        if (t > (verifiedAt.get(a.vendor_id) || 0)) verifiedAt.set(a.vendor_id, t)
    }

    const empty = list.filter(v => !withProduct.has(v.id))
    const due: FirstProductCandidate[] = []
    for (const v of empty) {
        const mine = log.filter(l => l.kind === 'first_product' && l.vendor_id === v.id)
        const sentCount = mine.filter(l => l.status === 'sent').length
        if (sentCount >= FIRST_PRODUCT_DAYS.length) continue
        const last = mine[0]
        if (last && now - new Date(last.sent_at).getTime() < 2 * DAY) continue
        const since = verifiedAt.get(v.id) || new Date(v.created_at).getTime()
        if (now - since < FIRST_PRODUCT_DAYS[sentCount] * DAY) continue
        due.push({ vendor: v, verifiedAt: since, number: sentCount + 1 })
    }
    return { due, withoutProduct: empty.length }
}

/* ───────────────────────────── 3. Résumés de la semaine ───────────────────────────── */

async function fetchAll<T>(build: (from: number, to: number) => any, page = 1000, max = 20_000): Promise<T[]> {
    const out: T[] = []
    for (let from = 0; from < max; from += page) {
        const { data, error } = await build(from, from + page - 1)
        if (error || !data) break
        out.push(...(data as T[]))
        if (data.length < page) break
    }
    return out
}

type OrderLite = { status: string; payment_method: string | null; items: any; total_amount: number | null; order_type: string | null }
const CONFIRMED = new Set(['confirmed', 'shipped', 'delivered'])

function orderCountsForVendor(o: OrderLite): boolean {
    return CONFIRMED.has(o.status) || (o.status === 'pending' && o.payment_method === 'cash')
}

interface WeekData {
    events: { shop_id: string | null; product_id: string | null; event_type: string }[]
    orders: OrderLite[]
}

async function loadWeek(client: AnyClient, sinceIso: string): Promise<WeekData> {
    const [events, orders] = await Promise.all([
        fetchAll<WeekData['events'][number]>((a, b) =>
            client.from('analytics_events').select('shop_id, product_id, event_type')
                .in('event_type', ['product_view', 'shop_view']).gte('created_at', sinceIso).range(a, b)),
        fetchAll<OrderLite>((a, b) =>
            client.from('orders').select('status, payment_method, items, total_amount, order_type')
                .gte('created_at', sinceIso).range(a, b)),
    ])
    return { events, orders: orders.filter(o => o.order_type !== 'subscription') }
}

/** Statistiques de la semaine pour chaque vendeur demandé. */
export async function computeWeeklyVendorStats(
    client: AnyClient,
    vendorIds: string[],
    now: number,
    week?: WeekData,
): Promise<Map<string, WeeklyVendorStats>> {
    const out = new Map<string, WeeklyVendorStats>()
    if (vendorIds.length === 0) return out
    const data = week || await loadWeek(client, new Date(now - 7 * DAY).toISOString())
    const { data: products } = await client.from('products').select('id, name, seller_id, is_draft').in('seller_id', vendorIds)
    const prodList = (products || []) as { id: string; name: string | null; seller_id: string; is_draft: boolean | null }[]
    const prodById = new Map(prodList.map(p => [p.id, p]))

    for (const id of vendorIds) {
        out.set(id, {
            productViews: 0, shopViews: 0, orders: 0, sales: 0,
            publishedProducts: prodList.filter(p => p.seller_id === id && p.is_draft !== true).length,
            topProducts: [],
        })
    }

    const viewsByProduct = new Map<string, number>()
    for (const e of data.events) {
        const owner = e.shop_id || (e.product_id ? prodById.get(e.product_id)?.seller_id : null)
        const s = owner ? out.get(owner) : undefined
        if (!s) continue
        if (e.event_type === 'shop_view') s.shopViews++
        else {
            s.productViews++
            if (e.product_id) viewsByProduct.set(e.product_id, (viewsByProduct.get(e.product_id) || 0) + 1)
        }
    }

    for (const o of data.orders) {
        const items = Array.isArray(o.items) ? o.items : []
        const bySeller = new Map<string, number>()
        for (const it of items) {
            if (!it?.seller_id || !out.has(it.seller_id)) continue
            const amount = (Number(it.price) || 0) * (Number(it.quantity) || 1)
            bySeller.set(it.seller_id, (bySeller.get(it.seller_id) || 0) + amount)
        }
        for (const [sellerId, amount] of bySeller) {
            const s = out.get(sellerId)!
            if (orderCountsForVendor(o)) s.orders++
            if (CONFIRMED.has(o.status)) s.sales += amount
        }
    }

    for (const [productId, views] of [...viewsByProduct].sort((a, b) => b[1] - a[1])) {
        const p = prodById.get(productId)
        const s = p ? out.get(p.seller_id) : undefined
        if (s && s.topProducts.length < 3) s.topProducts.push({ name: (p!.name || 'Produit').trim(), views })
    }
    return out
}

export async function computeWeeklyAdminStats(client: AnyClient, now: number, week?: WeekData): Promise<WeeklyAdminStats> {
    const sinceIso = new Date(now - 7 * DAY).toISOString()
    const data = week || await loadWeek(client, sinceIso)

    const [newVendors, newBuyers, approved, pending, newProducts, waiting, firstProduct] = await Promise.all([
        client.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'vendor').gte('created_at', sinceIso),
        client.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'buyer').gte('created_at', sinceIso),
        client.from('vendor_verifications').select('id', { count: 'exact', head: true }).eq('status', 'approved').gte('reviewed_at', sinceIso),
        client.from('vendor_verifications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        client.from('products').select('id', { count: 'exact', head: true }).gte('created_at', sinceIso),
        getWaitingVendors(client),
        getFirstProductDue(client, [], now),
    ])

    const confirmed = data.orders.filter(o => CONFIRMED.has(o.status))
    const gmv = confirmed.reduce((s, o) => s + (Number(o.total_amount) || 0), 0)

    // Boutiques les plus vues
    const viewsByShop = new Map<string, number>()
    for (const e of data.events) if (e.shop_id) viewsByShop.set(e.shop_id, (viewsByShop.get(e.shop_id) || 0) + 1)
    const topIds = [...viewsByShop].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id)
    let topVendors: WeeklyAdminStats['topVendors'] = []
    if (topIds.length) {
        const { data: shops } = await client.from('profiles').select('id, shop_name, store_name, full_name').in('id', topIds)
        const stats = await computeWeeklyVendorStats(client, topIds, now, data)
        topVendors = topIds.map(id => {
            const p = ((shops || []) as any[]).find(x => x.id === id)
            return {
                name: (p?.shop_name || p?.store_name || p?.full_name || 'Boutique').trim(),
                views: viewsByShop.get(id) || 0,
                orders: stats.get(id)?.orders || 0,
            }
        })
    }

    return {
        newVendors: newVendors.count || 0,
        newBuyers: newBuyers.count || 0,
        approvedVendors: approved.count || 0,
        pendingVerifications: pending.count || 0,
        waitingVendors: waiting.length,
        orders: confirmed.length,
        gmv,
        productViews: data.events.filter(e => e.event_type === 'product_view').length,
        newProducts: newProducts.count || 0,
        vendorsWithoutProduct: firstProduct.withoutProduct,
        topVendors,
    }
}

/** Vendeurs qui reçoivent le résumé : vérifiés, non suspendus, au moins 1 produit en ligne. */
export async function getWeeklyVendorRecipients(client: AnyClient): Promise<VendorProfileLite[]> {
    const { data: vendors } = await client
        .from('profiles')
        .select(VENDOR_SELECT)
        .eq('role', 'vendor')
        .eq('verification_status', 'verified')
    const list = ((vendors || []) as (VendorProfileLite & { is_suspended?: boolean })[]).filter(v => !v.is_suspended && v.email)
    if (list.length === 0) return []
    const { data: products } = await client.from('products').select('seller_id, is_draft').in('seller_id', list.map(v => v.id))
    const active = new Set(
        ((products || []) as { seller_id: string; is_draft: boolean | null }[])
            .filter(p => p.is_draft !== true)
            .map(p => p.seller_id),
    )
    return list.filter(v => active.has(v.id))
}

/* ───────────────────────────── Passage quotidien du robot ───────────────────────────── */

export interface LifecycleRunReport {
    skipped?: string
    dryRun: boolean
    newVendorAlerts: string[]
    firstProduct: string[]
    weeklyVendor: string[]
    weeklyAdmin: string[]
    sent: number
    failed: number
}

/**
 * À appeler une fois par jour (cron 9 h, heure du Congo).
 * dryRun : calcule qui recevrait quoi, sans rien envoyer ni écrire.
 * forceWeekly : envoie les résumés même si on n'est pas lundi (tests).
 */
export async function runVendorLifecycleEmails(
    client: AnyClient,
    opts: { dryRun?: boolean; now?: number; forceWeekly?: boolean } = {},
): Promise<LifecycleRunReport> {
    const dryRun = !!opts.dryRun
    const now = opts.now ?? Date.now()
    const report: LifecycleRunReport = { dryRun, newVendorAlerts: [], firstProduct: [], weeklyVendor: [], weeklyAdmin: [], sent: 0, failed: 0 }

    if (!dryRun && !isBrevoConfigured()) return { ...report, skipped: 'BREVO_API_KEY absente' }

    const log = await getEmailLog(client, ['admin_new_vendor', 'first_product', 'weekly_vendor', 'weekly_admin'], new Date(now - 60 * DAY).toISOString())
    if (log === null && !dryRun) return { ...report, skipped: 'table vendor_email_log absente' }
    const history = log || []

    const budget = () => report.sent + report.failed < MAX_PER_RUN
    const count = (r: { ok: boolean }) => { if (r.ok) report.sent++; else report.failed++ }
    const label = (v: VendorProfileLite) => `${shopOf(v) || firstNameOf(v)} <${v.email || 'sans e-mail'}>`

    // 1. Rattrapage des alertes « nouveau vendeur » (si l'envoi à l'inscription a échoué)
    const since = new Date(now - NEW_VENDOR_CATCHUP_DAYS * DAY).toISOString()
    const { data: recent } = await client
        .from('profiles')
        .select(VENDOR_SELECT)
        .eq('role', 'vendor')
        .or(`created_at.gte.${since},vendor_terms_accepted_at.gte.${since}`)
    const alerted = new Set(history.filter(l => l.kind === 'admin_new_vendor' && l.status === 'sent').map(l => l.vendor_id))
    for (const v of (recent || []) as VendorProfileLite[]) {
        if (alerted.has(v.id) || !budget()) continue
        report.newVendorAlerts.push(label(v))
        if (!dryRun) {
            const r = await sendNewVendorAlert(client, v, 'auto')
            report.sent += r.sent
            report.failed += r.failed
        }
    }

    // 2. « Publiez votre premier produit »
    const { due } = await getFirstProductDue(client, history, now)
    for (const c of due) {
        if (!c.vendor.email || !budget()) continue
        report.firstProduct.push(`${label(c.vendor)} (e-mail ${c.number})`)
        if (!dryRun) {
            const { subject, html } = firstProductEmail(c.vendor, c.number)
            count(await sendAndLog(client, {
                kind: 'first_product', vendorId: c.vendor.id, to: c.vendor.email, toName: firstNameOf(c.vendor),
                subject, html, period: String(c.number), trigger: 'auto',
            }))
        }
    }

    // 3. Résumés du lundi
    if (isMondayInCongo(now) || opts.forceWeekly) {
        const period = weekKey(now)
        const week = await loadWeek(client, new Date(now - 7 * DAY).toISOString())

        const done = new Set(history.filter(l => l.kind === 'weekly_vendor' && l.period === period && l.status === 'sent').map(l => l.vendor_id))
        const vendors = (await getWeeklyVendorRecipients(client)).filter(v => !done.has(v.id))
        const stats = await computeWeeklyVendorStats(client, vendors.map(v => v.id), now, week)
        for (const v of vendors) {
            if (!budget()) break
            const s = stats.get(v.id)!
            report.weeklyVendor.push(`${label(v)} : ${s.productViews} vues produits, ${s.shopViews} visites, ${s.orders} cde, ${formatFcfa(s.sales)}`)
            if (!dryRun) {
                const { subject, html } = weeklyVendorEmail(v, s, now)
                count(await sendAndLog(client, {
                    kind: 'weekly_vendor', vendorId: v.id, to: v.email!, toName: firstNameOf(v), subject, html, period, trigger: 'auto',
                }))
            }
        }

        const adminDone = new Set(history.filter(l => l.kind === 'weekly_admin' && l.period === period && l.status === 'sent').map(l => l.email))
        const admins = (await getAdminRecipients(client)).filter(e => !adminDone.has(e))
        if (admins.length) {
            const s = await computeWeeklyAdminStats(client, now, week)
            for (const to of admins) {
                if (!budget()) break
                report.weeklyAdmin.push(`${to} : ${s.orders} cde, ${formatFcfa(s.gmv)}, ${s.newVendors} nouveaux vendeurs`)
                if (!dryRun) {
                    const { subject, html } = weeklyAdminEmail(s, now)
                    count(await sendAndLog(client, { kind: 'weekly_admin', vendorId: null, to, subject, html, period, trigger: 'auto' }))
                }
            }
        }
    }

    return report
}

export { VENDOR_SELECT }
