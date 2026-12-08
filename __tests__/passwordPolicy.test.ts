import { describe, expect, it } from 'vitest'
import { isPasswordStrong, passwordPolicyError, passwordRuleResults } from '@/lib/passwordPolicy'

const ok = (pw: string) => Object.fromEntries(passwordRuleResults(pw).map(r => [r.id, r.ok]))

describe('règles du mot de passe', () => {
    it('chaque règle passe au vert indépendamment', () => {
        expect(ok('')).toEqual({ length: false, upper: false, lower: false, digit: false, special: false })
        expect(ok('7')).toMatchObject({ digit: true, upper: false, lower: false, special: false })
        expect(ok('A')).toMatchObject({ upper: true, lower: false })
        expect(ok('é')).toMatchObject({ lower: true })
        expect(ok('#')).toMatchObject({ special: true })
        expect(ok('a b')).toMatchObject({ special: false })
        expect(ok('abcdefgh')).toMatchObject({ length: true })
    })
    it('mot de passe solide seulement si tout est respecté', () => {
        expect(isPasswordStrong('Mayombe#2026')).toBe(true)
        expect(isPasswordStrong('mayombe2026')).toBe(false)
        expect(isPasswordStrong('Ma#1')).toBe(false)
        expect(passwordPolicyError('Mayombe#2026')).toBeNull()
        expect(passwordPolicyError('mayombe2026')).toContain('une lettre majuscule')
        expect(passwordPolicyError('mayombe2026')).toContain('un caractère spécial')
    })
})
