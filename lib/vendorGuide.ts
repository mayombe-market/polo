/**
 * Guide vendeur — questions / réponses pas à pas, avec captures du vrai espace vendeur
 * (e-mails et numéros masqués). Images légères en WebP dans /public/guide-vendeur.
 */

import { TRUST_BADGES, TRUST_THRESHOLDS, TRUST_WHY } from '@/lib/trustBadges'

export interface GuideStep {
    text: string
    /** Nom du fichier dans /public/guide-vendeur (sans extension) */
    img?: string
    imgAlt?: string
}

export interface GuideQuestion {
    id: string
    q: string
    steps: GuideStep[]
    tip?: string
    link?: { href: string; label: string }
}

export interface GuideSection {
    id: string
    title: string
    emoji: string
    questions: GuideQuestion[]
}

/** Dimensions des images (largeur 560 px) — évite que la page saute pendant le chargement */
export const GUIDE_IMG_SIZES: Record<string, [number, number]> = {
    'accueil-menu': [560, 70],
    'accueil-partager': [560, 373],
    'boutique-partager': [560, 752],
    commandes: [560, 624],
    'parametres-cod': [560, 682],
    'parametres-coord': [560, 402],
    'parametres-enregistrer': [560, 294],
    'parametres-infos': [560, 717],
    'parametres-livraison': [560, 962],
    'parametres-momo': [560, 861],
    'parametres-photos': [560, 689],
    'produit-ameliorer': [560, 323],
    'produit-essentiel': [560, 811],
    'produit-photo': [560, 746],
    'produit-publier': [560, 308],
    'produit-tailles': [560, 430],
    'produits-nouveau': [560, 626],
    'pub-offerte': [560, 768],
    stats: [560, 804],
}

const SAVE_STEP: GuideStep = {
    text: 'Tout en bas de la page, touchez « Enregistrer les paramètres ». Sans cela, vos changements ne sont pas gardés.',
    img: 'parametres-enregistrer',
    imgAlt: 'Bouton « Enregistrer les paramètres »',
}

const OPEN_SETTINGS: GuideStep = {
    text: 'Dans votre espace vendeur, touchez « Plus » en bas à droite, puis « Paramètres ».',
}

export const VENDOR_GUIDE: GuideSection[] = [
    {
        id: 'demarrer',
        title: 'Bien démarrer',
        emoji: '🚀',
        questions: [
            {
                id: 'se-reperer',
                q: 'Comment me repérer dans mon espace vendeur ?',
                steps: [
                    {
                        text: 'La barre en bas de l’écran vous emmène partout : « Accueil » (votre résumé), « Produits », « Commandes », « Messages » et « Plus ».',
                        img: 'accueil-menu',
                        imgAlt: 'Barre de navigation en bas de l’espace vendeur',
                    },
                    { text: '« Plus » ouvre le reste : Ma boutique, Statistiques, Paiements, Vérification, Paramètres et ce Guide.' },
                ],
            },
            {
                id: 'verifier-compte',
                q: 'Comment faire vérifier mon compte ?',
                steps: [
                    { text: 'Touchez « Plus », puis « Vérification ».' },
                    { text: 'Prenez en photo le recto et le verso de votre pièce d’identité. Une photo normale du téléphone suffit : elle est allégée automatiquement.' },
                    { text: 'Écrivez votre nom complet exactement comme sur la pièce, puis votre adresse.' },
                    { text: 'Touchez « Soumettre ma vérification ». Un administrateur vous répond sous 24 à 48 h, par e-mail et par notification.' },
                ],
                tip: 'Inutile de renvoyer vos documents pendant l’attente. Après 24 h, un bouton « Relancer l’administrateur » apparaît.',
                link: { href: '/vendor/verification', label: 'Ouvrir la vérification' },
            },
        ],
    },
    {
        id: 'boutique',
        title: 'Remplir ma boutique',
        emoji: '🏪',
        questions: [
            {
                id: 'photo-couverture',
                q: 'Comment mettre ma photo et l’image de couverture ?',
                steps: [
                    OPEN_SETTINGS,
                    {
                        text: '① « Ajouter une photo » : votre logo, ou une photo nette de vous ou de votre boutique. ② « Ajouter une couverture » : la grande image en haut de votre page boutique.',
                        img: 'parametres-photos',
                        imgAlt: 'Boutons « Ajouter une photo » et « Ajouter une couverture »',
                    },
                    SAVE_STEP,
                ],
                tip: 'Une boutique avec photo et couverture inspire beaucoup plus confiance aux clients.',
            },
            {
                id: 'nom-description',
                q: 'Comment écrire le nom, le slogan et la description ?',
                steps: [
                    OPEN_SETTINGS,
                    {
                        text: '① Le nom de la boutique. ② Le slogan : une phrase courte (75 caractères), par exemple « Chaussures neuves livrées à Brazzaville ». ③ La description : ce que vous vendez, où vous êtes, comment vous livrez.',
                        img: 'parametres-infos',
                        imgAlt: 'Champs Nom de la boutique, Slogan et Description',
                    },
                    SAVE_STEP,
                ],
            },
            {
                id: 'telephone-ville',
                q: 'Comment renseigner mon téléphone et ma ville ?',
                steps: [
                    OPEN_SETTINGS,
                    {
                        text: 'Dans « Coordonnées » : ① votre numéro de téléphone, ② votre ville. La ville sert à calculer la livraison et à montrer vos produits aux clients proches.',
                        img: 'parametres-coord',
                        imgAlt: 'Champs Téléphone et Ville',
                    },
                    SAVE_STEP,
                ],
            },
            {
                id: 'livraison',
                q: 'Comment choisir ma façon de livrer ?',
                steps: [
                    OPEN_SETTINGS,
                    {
                        text: 'Dans « Ma livraison », choisissez ① une seule option : « Livraison gratuite », « Selon la distance » (prix calculé selon la position du client) ou « Je ne livre pas » (le client vient chercher). Si vous choisissez « Selon la distance », touchez « Je suis à ma boutique : enregistrer ma position » quand vous êtes sur place. Puis ② « Enregistrer ma livraison ».',
                        img: 'parametres-livraison',
                        imgAlt: 'Options de livraison et bouton « Enregistrer ma livraison »',
                    },
                ],
                tip: 'Le prix de livraison s’affiche au client avant qu’il commande : pas de mauvaise surprise.',
            },
            {
                id: 'mobile-money',
                q: 'Comment recevoir les paiements MTN MoMo et Airtel Money ?',
                steps: [
                    OPEN_SETTINGS,
                    {
                        text: 'Dans « Numéros de paiement Mobile Money » : ① le nom du titulaire, écrit exactement comme chez votre opérateur, ② votre numéro MTN MoMo (06…), ③ votre numéro Airtel Money (05…). Laissez vide l’opérateur que vous n’utilisez pas.',
                        img: 'parametres-momo',
                        imgAlt: 'Champs Nom du titulaire, numéro MTN MoMo et numéro Airtel Money',
                    },
                    { text: 'Touchez « Enregistrer » sous cette partie.' },
                ],
                tip: 'Ces numéros sont montrés au client au moment de payer : l’argent arrive directement chez vous. Vérifiez-les bien.',
            },
            {
                id: 'paiement-livraison',
                q: 'Comment accepter le paiement à la livraison ou le retrait en boutique ?',
                steps: [
                    OPEN_SETTINGS,
                    {
                        text: 'Activez « Paiement cash à la livraison » et/ou « Paiement au retrait en boutique ». Pour le retrait, écrivez l’adresse de votre boutique et la durée de réservation (24 h par défaut). Puis touchez « Enregistrer ».',
                        img: 'parametres-cod',
                        imgAlt: 'Interrupteurs paiement à la livraison et retrait en boutique',
                    },
                ],
            },
        ],
    },
    {
        id: 'produits',
        title: 'Mes produits',
        emoji: '📦',
        questions: [
            {
                id: 'ajouter-produit',
                q: 'Comment mettre un produit en ligne ?',
                steps: [
                    {
                        text: 'Touchez « Produits » en bas, puis « Nouveau produit ».',
                        img: 'produits-nouveau',
                        imgAlt: 'Bouton « Nouveau produit »',
                    },
                    {
                        text: 'Touchez « Ajouter la photo principale » : prenez une photo ou choisissez-la dans votre galerie.',
                        img: 'produit-photo',
                        imgAlt: 'Zone « Ajouter la photo principale »',
                    },
                    {
                        text: 'Remplissez ① le nom du produit, ② le prix en FCFA, ③ la catégorie puis la sous-catégorie. Touchez le petit « ? » à côté d’un champ pour voir un exemple.',
                        img: 'produit-essentiel',
                        imgAlt: 'Champs Nom du produit, Prix et Catégorie',
                    },
                    {
                        text: 'En bas, la liste coche ce qui est prêt. Quand tout est coché, touchez « Publier le produit ».',
                        img: 'produit-publier',
                        imgAlt: 'Liste à cocher et bouton « Publier le produit »',
                    },
                ],
                tip: 'Votre compte doit être vérifié pour publier.',
            },
            {
                id: 'belle-photo',
                q: 'Comment faire de belles photos qui donnent envie ?',
                steps: [
                    {
                        text: 'Après avoir ajouté une photo, deux boutons apparaissent : « Recadrer » centre le produit, « Studio » ajoute des dimensions ou un petit texte (ex : « Neuf »).',
                        img: 'produit-ameliorer',
                        imgAlt: 'Explication des boutons Recadrer et Studio',
                    },
                    { text: 'Photographiez à la lumière du jour, sur un fond uni (mur clair, drap), le produit en entier et bien net.' },
                    { text: 'Ajoutez jusqu’à 5 autres photos : de face, de dos, de côté, un détail, le produit porté ou utilisé.' },
                ],
            },
            {
                id: 'tailles-couleurs',
                q: 'Comment ajouter les tailles et les couleurs ?',
                steps: [
                    {
                        text: 'Dans le formulaire du produit, ouvrez « Tailles et couleurs ».',
                        img: 'produit-tailles',
                        imgAlt: 'Ligne « Tailles et couleurs »',
                    },
                    { text: 'Touchez « Cocher les tailles courantes » pour aller vite, puis décochez celles que vous n’avez pas. Touchez les couleurs disponibles.' },
                ],
                tip: 'Facultatif, mais le client choisit sa taille directement : moins de questions, plus de ventes.',
            },
            {
                id: 'supprimer-produit',
                q: 'Comment retirer un produit ?',
                steps: [
                    { text: 'Touchez « Produits » en bas.' },
                    { text: 'Sur le produit à retirer, touchez l’icône corbeille, puis confirmez.' },
                ],
                tip: 'Pour corriger une erreur importante, retirez le produit puis publiez-le de nouveau.',
            },
        ],
    },
    {
        id: 'commandes',
        title: 'Commandes et paiements',
        emoji: '🛒',
        questions: [
            {
                id: 'nouvelle-commande',
                q: 'Comment savoir que j’ai une nouvelle commande ?',
                steps: [
                    { text: 'Acceptez les notifications quand le site vous le propose : vous êtes alerté même téléphone verrouillé. Vous recevez aussi un e-mail.' },
                    {
                        text: 'Touchez « Commandes » en bas. Les onglets trient vos commandes : Nouvelles, Confirmées, Expédiées, Livrées.',
                        img: 'commandes',
                        imgAlt: 'Page Commandes avec ses onglets',
                    },
                ],
            },
            {
                id: 'paiement-recu',
                q: 'Le client dit avoir payé : que dois-je faire ?',
                steps: [
                    { text: 'Le client vous paie directement sur votre numéro MTN ou Airtel, puis il entre son code de transaction.' },
                    { text: 'En haut de « Commandes », une carte vous montre le montant attendu, l’opérateur, le numéro qui a payé et le code donné par le client.' },
                    { text: 'Vérifiez sur votre téléphone (SMS Mobile Money) que l’argent est bien arrivé avec ce code.' },
                    { text: 'Argent reçu → touchez « Paiement reçu » : la commande est confirmée et le client est prévenu. Argent pas reçu → « Paiement non reçu » : la commande est annulée.' },
                ],
                tip: 'Votre réponse est définitive : vérifiez toujours le SMS avant de répondre. Répondez vite, le client attend.',
            },
            {
                id: 'commande-cash',
                q: 'Comment gérer une commande payée à la livraison ?',
                steps: [
                    { text: 'Dans « Commandes », touchez « Accepter COD » (ou « Refuser » si vous ne pouvez pas la servir).' },
                    { text: 'Livrez le colis. Le client vous donne son code de livraison (6 caractères) et vous paie en espèces.' },
                    { text: 'Écrivez ce code dans la case « Code 6 car. » de la commande, puis validez l’encaissement.' },
                ],
            },
        ],
    },
    {
        id: 'badges',
        title: 'Mes badges Mayombe Confiance',
        emoji: '🏅',
        questions: [
            {
                id: 'badges-pourquoi',
                q: 'Pourquoi les badges sont importants ?',
                steps: TRUST_WHY.map(text => ({ text })),
                tip: 'Suivez vos badges dans « Mes objectifs », sur l’accueil de votre espace vendeur.',
            },
            {
                id: 'badges-liste',
                q: 'Les 5 badges et comment les obtenir',
                steps: TRUST_BADGES.map(b => ({ text: `${b.label} : ${b.howTo}` })),
                link: { href: '/vendor/dashboard?tab=reputation', label: 'Voir mes badges' },
            },
            {
                id: 'vente-reussie',
                q: 'Comment une vente compte pour mes badges ?',
                steps: [
                    { text: 'Quand vous remettez le colis, demandez au client son code de livraison (6 caractères).' },
                    { text: 'Dans « Commandes », tapez ce code sur la commande, puis touchez « Livrée » (ou « Cash reçu · Livrée » pour un paiement à la livraison).' },
                    { text: 'Plus rapide : le client peut aussi vous montrer un QR code. Scannez-le avec l’appareil photo de votre téléphone, puis touchez « Confirmer la livraison ». Une fois validé, ce QR ne marche plus.' },
                    { text: 'La commande passe « livrée » : c’est une vente réussie. Sans le code, elle ne compte pas.' },
                ],
                tip: 'Ne demandez jamais le code avant d’avoir remis le colis : le client le garde jusqu’à la livraison.',
            },
            {
                id: 'rencontre',
                q: 'Comment avoir le badge « Rencontré par Mayombe » ?',
                steps: [
                    { text: `Il faut au moins ${TRUST_THRESHOLDS.meetMinSales} ventes réussies et 1 mois sur Mayombe Market.` },
                    { text: 'Touchez « Plus », puis « Confiance ». Sur le badge « Rencontré par Mayombe », choisissez « En personne » ou « Appel vidéo », puis envoyez votre demande.' },
                    { text: 'L’équipe Mayombe accepte la rencontre et vous appelle pour fixer le jour.' },
                    { text: 'En vidéo, montrez vos produits et votre lieu de vente. Après la rencontre, vous recevez un message de félicitations et le badge s’affiche sur votre boutique.' },
                ],
                link: { href: '/vendor/dashboard?tab=reputation', label: 'Demander une rencontre' },
            },
            {
                id: 'avis-clients',
                q: 'Comment répondre aux avis de mes clients ?',
                steps: [
                    { text: 'Après la livraison, le client peut noter votre boutique. Vous voyez ses avis dans « Mayombe Confiance ».' },
                    { text: 'Touchez « Répondre » sous l’avis : restez poli, même face à une critique. Les acheteurs lisent vos réponses.' },
                    { text: 'Un avis faux ou insultant ? Touchez « Signaler » : l’équipe le vérifie. Les avis ne peuvent pas être supprimés par le vendeur.' },
                ],
                tip: `Avec au moins ${TRUST_THRESHOLDS.excellenceMinReviews} avis et une note de 4,5/5, vous gagnez « Excellence client ».`,
            },
        ],
    },
    {
        id: 'vendre-plus',
        title: 'Vendre plus',
        emoji: '📈',
        questions: [
            {
                id: 'partager-boutique',
                q: 'Comment partager ma boutique sur WhatsApp et Facebook ?',
                steps: [
                    {
                        text: 'Sur l’Accueil de votre espace, touchez « Copier le lien », puis collez-le dans WhatsApp (statut, groupes) ou Facebook.',
                        img: 'accueil-partager',
                        imgAlt: 'Carte « Partagez votre boutique » et bouton « Copier le lien »',
                    },
                    {
                        text: 'Dans « Plus » → « Ma boutique » : ① « Voir ma boutique » pour la voir comme un client, ② des boutons prêts pour Facebook, TikTok et Instagram.',
                        img: 'boutique-partager',
                        imgAlt: 'Boutons Voir ma boutique et Partager sur Facebook',
                    },
                ],
                tip: 'Partagez un produit précis plutôt que toute la boutique : un beau produit attire plus de clics.',
            },
            {
                id: 'pub-offerte',
                q: 'Comment avoir une publicité offerte ?',
                steps: [
                    {
                        text: 'Ouvrez « Campagnes publicitaires » et touchez le produit à mettre en vitrine. Il sera montré sur la page d’accueil jusqu’à 7 jours, gratuitement pendant le lancement.',
                        img: 'pub-offerte',
                        imgAlt: 'Page Campagnes publicitaires, publicités offertes',
                    },
                    { text: 'L’équipe vérifie chaque publicité avant sa mise en ligne.' },
                ],
                link: { href: '/vendor/ad-campaigns', label: 'Ouvrir les publicités' },
            },
            {
                id: 'statistiques',
                q: 'Comment voir combien de personnes visitent ma boutique ?',
                steps: [
                    {
                        text: 'Touchez « Plus », puis « Statistiques ». Choisissez la période : aujourd’hui, 7 jours, 30 jours…',
                        img: 'stats',
                        imgAlt: 'Page Statistiques',
                    },
                    { text: 'Vous voyez les visites de votre boutique, les vues de vos produits, vos commandes et votre chiffre d’affaires.' },
                ],
                tip: 'Beaucoup de vues mais peu de commandes ? Améliorez les photos, la description ou le prix.',
            },
            {
                id: 'conseils',
                q: 'Mes 8 conseils pour vendre plus',
                steps: [
                    { text: '1. Des photos nettes, à la lumière du jour, sur fond uni, avec plusieurs angles.' },
                    { text: '2. Un nom clair : marque, modèle, couleur, taille (ex : « Baskets blanches cuir pointure 42 »).' },
                    { text: '3. Un prix juste : regardez les prix des produits semblables sur le site.' },
                    { text: '4. Une description honnête : état, ce qui est inclus, délai de livraison.' },
                    { text: '5. Répondez vite aux messages et confirmez les paiements rapidement.' },
                    { text: '6. Gardez votre stock à jour : retirez ce qui n’est plus disponible.' },
                    { text: '7. Partagez vos produits chaque jour sur WhatsApp et Facebook.' },
                    { text: '8. Demandez un avis à vos clients satisfaits : les étoiles rassurent les nouveaux acheteurs.' },
                ],
            },
        ],
    },
]
