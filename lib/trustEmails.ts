import 'server-only'
import { escapeHtml } from '@/lib/escapeHtml'
import { SITE, button, helpLine, layout, vendorFooter } from '@/lib/vendorLifecycleEmails'
import { MEET_MODE_LABEL } from '@/lib/trustBadges'

/**
 * E-mails Mayombe Confiance (envoyés par Brevo, tracés dans trust_audit_log).
 * Badge dessiné en HTML (pas d'image) : il s'affiche dans toutes les messageries.
 */

const BADGE_HTML = `
  <div style="text-align:center;margin:6px 0 18px">
    <span style="display:inline-block;padding:10px 18px;border-radius:999px;background:#f0f9ff;border:2px solid #7dd3fc;color:#0369a1;font-size:16px;font-weight:800">
      &#129309;&nbsp; Rencontré par Mayombe
    </span>
  </div>`

export function metBadgeGrantedEmail(input: { firstName: string; shopName: string; mode: 'in_person' | 'video' | null }): { subject: string; html: string } {
    const how = input.mode ? ` ${MEET_MODE_LABEL[input.mode]}` : ''
    const body = `
      <p style="margin:0 0 14px;font-size:15px">Bonjour ${escapeHtml(input.firstName)},</p>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6"><b>Félicitations !</b> Merci pour notre rencontre${escapeHtml(how)}. Votre boutique <b>${escapeHtml(input.shopName)}</b> reçoit le badge :</p>
      ${BADGE_HTML}
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6">Il s'affiche dès maintenant sur votre boutique et sur chacun de vos produits. Les clients savent que l'équipe Mayombe vous connaît : ils achètent plus facilement.</p>
      <p style="margin:0 0 6px;font-size:13px;color:#475569;line-height:1.6"><b>Pour aller plus loin :</b> continuez à livrer avec le code de livraison et à demander un avis à vos clients pour gagner « Vendeur expérimenté » et « Excellence client ».</p>
      <div style="text-align:center;margin:20px 0 4px">${button(`${SITE}/vendor/dashboard?tab=reputation`, 'Voir mes badges')}</div>
      ${helpLine}`
    return {
        subject: 'Félicitations : vous avez le badge « Rencontré par Mayombe »',
        html: layout({ badge: 'Mayombe Confiance', title: 'Nouveau badge obtenu', body, footer: vendorFooter }),
    }
}
