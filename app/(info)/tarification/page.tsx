import { redirect } from 'next/navigation'

/**
 * Ancienne page « Tarification & Commissions » (abonnements payants, commissions 4–10 %).
 * La vente est gratuite et sans commission (FEATURES.subscriptions / commissions = false) :
 * on renvoie vers « Devenir vendeur ». L'ancienne version reste dans l'historique git.
 */
export default function TarificationPage() {
    redirect('/devenir-vendeur')
}
