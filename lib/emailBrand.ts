/**
 * Logo Mayombe Market dans les e-mails (source unique).
 * L'image est servie par le site : public/logo-email.png (160 px, affichée en 56 px).
 */
const LOGO_URL = 'https://www.mayombe-market.com/logo-email.png'

/** Logo centré (en-têtes sombres). */
export const EMAIL_LOGO = `<img src="${LOGO_URL}" width="56" height="56" alt="Mayombe Market" style="display:block;margin:0 auto 14px;border:0;outline:none;width:56px;height:56px;border-radius:14px;">`

/** Logo aligné à gauche (en-têtes orange des e-mails Brevo). */
export const EMAIL_LOGO_LEFT = `<img src="${LOGO_URL}" width="48" height="48" alt="Mayombe Market" style="display:block;margin:0 0 12px;border:0;outline:none;width:48px;height:48px;border-radius:12px;">`
