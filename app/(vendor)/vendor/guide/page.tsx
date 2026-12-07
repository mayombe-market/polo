import type { Metadata } from 'next'
import VendorGuide from '@/app/components/VendorGuide'

export const metadata: Metadata = {
    title: 'Guide vendeur — Mayombe Market',
    description: 'Comment utiliser votre espace vendeur, remplir votre boutique et vendre plus, étape par étape.',
}

export default function VendorGuidePage() {
    return <VendorGuide />
}
