/**
 * Règles du mot de passe pour les NOUVEAUX mots de passe (inscription, réinitialisation, changement).
 * Source de vérité unique : la liste affichée sous le champ (PasswordPolicyChecklist)
 * et la vérification avant envoi utilisent toutes deux ces règles.
 * La connexion n'applique pas ces règles : les anciens comptes gardent leur mot de passe.
 */

export const PASSWORD_MIN_LENGTH = 8

export type PasswordRuleId = 'length' | 'upper' | 'lower' | 'digit' | 'special'

export const PASSWORD_RULES: { id: PasswordRuleId; label: string; test: (pw: string) => boolean }[] = [
    { id: 'length', label: `Au moins ${PASSWORD_MIN_LENGTH} caractères`, test: pw => [...pw].length >= PASSWORD_MIN_LENGTH },
    { id: 'upper', label: 'Une lettre majuscule (A, B, C…)', test: pw => /\p{Lu}/u.test(pw) },
    { id: 'lower', label: 'Une lettre minuscule (a, b, c…)', test: pw => /\p{Ll}/u.test(pw) },
    { id: 'digit', label: 'Un chiffre (0, 1, 2…)', test: pw => /\p{Nd}/u.test(pw) },
    { id: 'special', label: 'Un caractère spécial (! @ # ? * …)', test: pw => /[^\p{L}\p{N}\s]/u.test(pw) },
]

export function passwordRuleResults(pw: string): { id: PasswordRuleId; label: string; ok: boolean }[] {
    return PASSWORD_RULES.map(r => ({ id: r.id, label: r.label, ok: r.test(pw) }))
}

export function isPasswordStrong(pw: string): boolean {
    return PASSWORD_RULES.every(r => r.test(pw))
}

/** Message d'erreur si le mot de passe ne respecte pas toutes les règles, sinon null. */
export function passwordPolicyError(pw: string): string | null {
    const missing = PASSWORD_RULES.filter(r => !r.test(pw))
    if (missing.length === 0) return null
    return 'Le mot de passe doit respecter toutes les règles en vert : ' +
        missing.map(r => r.label.replace(/ \(.*\)$/, '').toLowerCase()).join(', ') + '.'
}
