import LegalAccordionDocument from '@/app/components/legal/LegalAccordionDocument'
import { CLIENT_TERMS_ARTICLES } from '@/lib/legal/clientTermsArticles'

export const metadata = {
    title: "Conditions acheteur",
    description: "Vos engagements en tant qu'acheteur sur Mayombe Market.",
}

/** Document accepté à l'inscription (lien depuis complete-profile). */
export default function Page() {
    return (
        <LegalAccordionDocument
            outerClassName="bg-[#fafafa] dark:bg-slate-950"
            title="Conditions acheteur"
            breadcrumbLabel="Conditions acheteur"
            bannerTitle="Conditions acheteur"
            bannerDescription="Vos engagements en tant qu'acheteur sur Mayombe Market. Dernière mise à jour : décembre 2026."
            articles={CLIENT_TERMS_ARTICLES}
            defaultExpandedId="01"
        />
    )
}
