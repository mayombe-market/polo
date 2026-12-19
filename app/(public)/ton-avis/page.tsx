import type { Metadata } from 'next'
import TonAvisClient from './TonAvisClient'

export const metadata: Metadata = {
    title: 'Votre avis compte',
    description: 'Dites-nous ce qui vous manque sur Mayombe Market et ce que nous devons améliorer. Nous lisons tous les messages.',
}

export default function TonAvisPage() {
    return <TonAvisClient />
}
