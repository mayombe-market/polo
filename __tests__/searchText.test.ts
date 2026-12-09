import { describe, it, expect } from 'vitest'
import { searchTokens, normalizeSearchText, accentInsensitivePattern, stemWord, tokenScore } from '@/lib/searchText'

describe('searchText', () => {
    it('retire accents et majuscules', () => {
        expect(normalizeSearchText('Sac À Main Élégant')).toBe('sac a main elegant')
    })
    it('retire le pluriel simple', () => {
        expect(stemWord('robes')).toBe('robe')
        expect(stemWord('bijoux')).toBe('bijou')
        expect(stemWord('sacs')).toBe('sac')
        expect(stemWord('bus')).toBe('bus')
    })
    it('découpe la recherche en mots utiles', () => {
        expect(searchTokens('Robes de soirée')).toEqual(['robe', 'soiree'])
        expect(searchTokens('sac à main')).toEqual(['sac', 'main'])
        expect(searchTokens('  ,, ')).toEqual([])
        expect(searchTokens("l'iPhone 13")).toEqual(['iphone', '13'])
    })
    it('construit un motif sans injection', () => {
        expect(accentInsensitivePattern('robe')).toBe('r[oôöóõ]b[eéèêë]')
        expect(accentInsensitivePattern('a,b)(.')).toBe('[aàâäáã]b')
        for (const t of searchTokens('x),name.eq.(y')) expect(t).toMatch(/^[a-z0-9]+$/)
    })
    it('le motif trouve le mot accentué', () => {
        const re = new RegExp(accentInsensitivePattern('cosmetique'), 'i')
        expect(re.test('Emma cosmétiques')).toBe(true)
    })
    it('score : le nom compte plus que la description', () => {
        expect(tokenScore('robe', { name: 'Robe élégante' })).toBeGreaterThan(tokenScore('robe', { desc: 'robe' }))
    })
})
