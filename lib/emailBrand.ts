/**
 * Marque Mayombe Market dans les e-mails (source unique) : logo cliquable + lien vers le site.
 * L'image est servie par le site : public/logo-email.png (160 px, affichée en 48–56 px).
 */
const SITE_URL = 'https://www.mayombe-market.com'
const LOGO_URL = `${SITE_URL}/logo-email.png`

/** Logo centré (en-têtes sombres), cliquable vers le site. */
export const EMAIL_LOGO = `<a href="${SITE_URL}" target="_blank" style="display:block;width:56px;margin:0 auto 14px;text-decoration:none;"><img src="${LOGO_URL}" width="56" height="56" alt="Mayombe Market" style="display:block;border:0;outline:none;width:56px;height:56px;border-radius:14px;"></a>`

/** Logo aligné à gauche (en-têtes orange des e-mails Brevo), cliquable vers le site. */
export const EMAIL_LOGO_LEFT = `<a href="${SITE_URL}" target="_blank" style="display:block;width:48px;margin:0 0 12px;text-decoration:none;"><img src="${LOGO_URL}" width="48" height="48" alt="Mayombe Market" style="display:block;border:0;outline:none;width:48px;height:48px;border-radius:12px;"></a>`

/** Lien visible vers le site, en bas de chaque e-mail. */
export const EMAIL_SITE_LINK = `<a href="${SITE_URL}" target="_blank" style="color:#16934E;font-weight:700;text-decoration:none;">www.mayombe-market.com</a>`
