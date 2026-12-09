import LegalAccordionDocument from '@/app/components/legal/LegalAccordionDocument'
import { VENDOR_TERMS_ARTICLES } from '@/lib/legal/vendorTermsArticles'

export const metadata = {
    title: "Conditions vendeur",
    description: "Vos engagements en tant que vendeur sur Mayombe Market. La vente est gratuite, sans commission.",
}

/** Document accepté à l'inscription (lien depuis complete-profile). */
export default function Page() {
    return (
        <LegalAccordionDocument
            outerClassName="bg-[#fafafa] dark:bg-slate-950"
            title="Conditions vendeur"
            breadcrumbLabel="Conditions vendeur"
            bannerTitle="Conditions vendeur"
            bannerDescription="Vos engagements en tant que vendeur sur Mayombe Market. La vente est gratuite, sans commission. Dernière mise à jour : décembre 2026."
            articles={VENDOR_TERMS_ARTICLES}
            defaultExpandedId="01"
        />
    )
}
