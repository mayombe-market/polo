'use client'

/**
 * Formulaire « Nouveau produit » (vendeur) — une seule page : photos, l’essentiel, détails facultatifs repliés, aide « ? » par champ.
 *
 * Stabilité & robustesse (résumé des choix d’implémentation) :
 * - **Verrou d’envoi** (`publishingLockRef`) : empêche deux soumissions simultanées avant que React n’ait peint `loading`.
 * - **Identifiant de run** (`publishRunIdRef` + `ownsPublishUi`) : si des opérations async se chevauchaient, seul le run actif
 *   réinitialise la barre de progression / `loading` dans le `finally` (évite courses sur l’état UI).
 * - **Uploads images** : `uploadImages` (lib/uploadImage.ts) — compression puis envoi binaire direct navigateur → Cloudinary (signature via `/api/upload/sign`), 2 à la fois (1 sur réseau lent), reprise automatique (directe puis par le site), photos déjà envoyées gardées entre deux « Publier », progression réelle.
 * - **createProduct (Server Action)** : `callCreateProductWithRetries` relance uniquement sur **timeout**, pas sur erreur métier
 *   renvoyée dans `{ error: string }` (évite doublons involontaires).
 * - **Feedback** : libellés d’étape (`publishLabel`) + barre de progression ; entrées fichier désactivées pendant `loading`.
 * - Session / compression / erreurs JWT : logique inchangée fonctionnellement, documentée dans les helpers existants.
 */
import type { Session } from '@supabase/supabase-js'
import { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react'
const AdCampaignModal = lazy(() => import('@/app/components/AdCampaignModal'))
const ProductPhotoStudio = lazy(() => import('@/app/components/ProductPhotoStudio'))
const ImageCropModal = lazy(() => import('@/app/components/ImageCropModal'))
import FilePreview from '@/app/components/FilePreview'
import type { StudioState } from '@/app/components/ProductPhotoStudio'
import { revalidateProducts } from '../actions/revalidate'
import { createProduct as serverCreateProduct } from '../actions/orders'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import { uploadImages } from '@/lib/uploadImage'
import {
    PRODUCT_VARIANT_COLORS,
    CLOTHING_SIZES,
    SHOE_SIZES,
    RING_SIZES,
    type SizeKind,
} from '@/lib/productVariantsPresets'
import {
    IMMOBILIER_CATEGORY,
    IMMOBILIER_SUBCATEGORIES,
    buildListingExtrasV1,
    subcategoryNeedsSurface,
} from '@/lib/realEstateListing'
import {
    ChevronDown, Upload, X, Check, Plus,
    Loader2, Tag, Palette, FileText,
    Camera, Ruler, Crop
} from 'lucide-react'
import type { ReactNode } from 'react'
import { NETWORK_TIMEOUT_MS } from '@/lib/networkTimeouts'
import { formatNumber } from '@/lib/formatNumber'

/** Contexte minimal pour la validation (module-scope = pas de TDZ). */
export type ProductFormValidationContext = {
    name: string
    selectedCategory: string
    selectedSubcategory: string
    price: string
    hasStock: boolean
    stockQuantity: string
    mainImage: File | null
    gallery: (File | null)[]
    isRealEstate: boolean
    rePriceNegotiable: boolean
    rePriceOnRequest: boolean
    reCity: string
    reDistrict: string
    reStreet: string
    reSurfaceValue: string
    reSurfaceUnit: 'm2' | 'ares'
    reRooms: string
    reBedrooms: string
    rePropertyCondition: string
    reLandLegalStatus: string
}

/**
 * Validation par étape — **globale**, chargée avec le module (pas dans le composant).
 */
function validateProductStep(s: number, ctx: ProductFormValidationContext): string | null {
    const {
        name,
        selectedCategory,
        selectedSubcategory,
        price,
        hasStock,
        stockQuantity,
        mainImage,
        gallery,
        isRealEstate,
        rePriceNegotiable,
        rePriceOnRequest,
        reCity,
        reDistrict,
        reSurfaceValue,
        rePropertyCondition,
        reLandLegalStatus,
    } = ctx
    switch (s) {
        case 1:
            if (!name.trim()) return "Le nom du produit est requis."
            if (!selectedCategory) return "Choisissez une catégorie."
            if (!selectedSubcategory) return "Choisissez une sous-catégorie."
            return null
        case 2: {
            if (isRealEstate) {
                if (hasStock) return "Le stock ne s’applique pas aux annonces immobilières — désactivez « Gérer le stock »."
                if (rePriceOnRequest || rePriceNegotiable) {
                    return null
                }
                const p = parseInt(price, 10)
                if (!p || p < 100 || p > 100000000) {
                    return "Indiquez un prix entre 100 et 100 000 000 FCFA, ou cochez « Prix négociable » / « Sur demande »."
                }
                return null
            }
            const p = parseInt(price, 10)
            if (!p || p < 100 || p > 100000000) return "Le prix doit être entre 100 et 100 000 000 FCFA."
            if (hasStock && (!stockQuantity || parseInt(stockQuantity, 10) < 1)) return "La quantité en stock est requise."
            return null
        }
        case 4: {
            if (!isRealEstate) return null
            if (!reCity.trim()) return "Indiquez la ville."
            if (!reDistrict.trim()) return "Indiquez le quartier (ex. Bacongo, Poto-Poto…)."
            if (!rePropertyCondition.trim()) return "Indiquez l’état du bien."
            if (!reLandLegalStatus.trim()) return "Indiquez le statut du terrain / document (titre foncier, arrêté…)."
            if (subcategoryNeedsSurface(selectedSubcategory)) {
                const s = parseFloat(reSurfaceValue.replace(',', '.'))
                if (!Number.isFinite(s) || s <= 0) return "La surface (m² ou ares) est requise pour les Terrains."
            }
            return null
        }
        case 5:
            if (!mainImage) return "L'image principale est obligatoire."
            return null
        default:
            return null
    }
}

const mesChoix: Record<string, string[]> = {
    "Mode & Beauté": ["Perruques & Mèches", "Vêtements Femme", "Vêtements Homme", "Chaussures", "Sacs & Pochettes", "Bijoux & Montres", "Cosmétiques & Maquillage", "Parfums"],
    "High-Tech": ["Smartphones & Tablettes", "Ordinateurs & Laptops", "Accessoires Tech", "Audio & Casques", "TV & Écrans", "Consoles & Jeux vidéo"],
    "Pharmacie & Santé": ["Matériel Médical", "Médicaments & Soins", "Compléments alimentaires", "Hygiène & Bien-être"],
    "Électroménager": ["Cuisinières & Fours", "Réfrigérateurs & Congélateurs", "Micro-ondes", "Lave-linge", "Climatiseurs & Ventilateurs", "Petit électroménager"],
    "Maison & Déco": ["Salons & Canapés", "Lits & Matelas", "Meubles", "Décoration", "Salle de bain", "Cuisine & Arts de la table"],
    "Pâtisserie & Traiteur": ["Gâteaux", "Viennoiseries", "Pâtisseries traditionnelles", "Sur commande", "Plats traiteur"],
    "Immobilier": [...IMMOBILIER_SUBCATEGORIES],
    "Alimentation & Boissons": ["Plats du jour", "Plats congolais", "Grillades & Brochettes", "Fast-food & Burgers", "Boissons", "Menus & Formules", "Accompagnements", "Épicerie & Produits locaux"],
    "Auto & Moto": ["Voitures", "Motos & Scooters", "Pièces détachées", "Accessoires auto"],
    "Bébé & Enfants": ["Vêtements enfants", "Jouets", "Poussettes & Accessoires", "Alimentation bébé"],
    "Sport & Loisirs": ["Équipements sportifs", "Vêtements de sport", "Fitness & Musculation", "Camping & Plein air"],
    "Services": ["Coiffure & Esthétique", "Réparation & Dépannage", "Cours & Formation", "Événementiel"],
    "Fournitures & Bureau": ["Papeterie", "Imprimantes & Encre", "Mobilier de bureau", "Fournitures scolaires"],
    "Agriculture & Élevage": ["Semences & Plants", "Engrais & Produits phyto", "Outils agricoles", "Animaux & Bétail"],
    "Matériaux & BTP": ["Ciment & Fer", "Plomberie", "Électricité", "Peinture & Finition", "Outillage"],
    "Bijoux & Montres": ["Bagues & Chevalières", "Colliers & Pendentifs", "Bracelets", "Boucles d'oreilles", "Montres Homme", "Montres Femme"],
    "Jouets & Jeux": ["Jouets 0-3 ans", "Jouets 3-8 ans", "Jeux de société", "Jeux éducatifs", "Jeux d'extérieur", "Déguisements & Accessoires"],
    "Animalerie": ["Chiens", "Chats", "Oiseaux", "Rongeurs & Lapins", "Alimentation animale", "Accessoires animaux"],
    "Livres & Culture": ["Livres scolaires", "Romans & Littérature", "Livres religieux", "BD & Manga", "Instruments de musique", "Loisirs créatifs"],
    "Bricolage & Outillage": ["Outillage électrique", "Outillage à main", "Visserie & Fixations", "Peinture & Lasure", "Mesure & Traçage", "Échelles & Escabeaux"],
    "Bagagerie & Voyage": ["Valises", "Sacs de voyage", "Sacs à dos", "Porte-documents & Sacoches", "Accessoires voyage"],
}

// ─── Configuration par catégorie ─────────────────────────────────────────────
type CatCfg = {
    /** Type de taille pré-sélectionné à l'entrée dans la catégorie */
    sizeKindDefault: SizeKind
    /** Libellés utilisés comme placeholders dans l'étape Détails */
    attrs: string[]
    /** Conseil photo affiché à l'étape Images */
    photoTip: string
    /** Petit badge informatif affiché dans l'étape Infos après sélection */
    badge?: string
}

/**
 * Transforme les caractéristiques saisies (étape 4) en paires { label, value }.
 * Le libellé vient de l'attribut recommandé de la catégorie (« Matière — ex: 100% coton » → « Matière »).
 */
function buildProductDetails(values: string[], attrs?: string[]): { label: string; value: string }[] {
    return values
        .map((raw, i) => {
            const value = raw.trim().slice(0, 120)
            if (!value) return null
            // Le vendeur a écrit lui-même « Matière : coton »
            const own = value.match(/^([^:]{2,40}):\s*(.+)$/)
            if (own) return { label: own[1].trim(), value: own[2].trim() }
            const hint = attrs?.[i]
            const label = hint ? hint.split(/\s+[—(-]\s*|\s*\(/)[0].trim().slice(0, 40) : ''
            return { label, value }
        })
        .filter((d): d is { label: string; value: string } => d !== null)
        .slice(0, 12)
}

const CATEGORY_CONFIG: Record<string, CatCfg> = {
    "Mode & Beauté": {
        sizeKindDefault: 'clothing',
        attrs: ['Genre (Femme / Homme / Mixte)', 'Coupe (Regular / Slim / Large)', 'Matière — ex: 100% coton', 'Entretien — ex: Lavage 30°C'],
        photoTip: 'Fond blanc conseillé · vue recto + détail tissu',
        badge: 'Matière & composition obligatoires',
    },
    "High-Tech": {
        sizeKindDefault: 'none',
        attrs: ['Marque et modèle exact', 'RAM + Stockage — ex: 8 Go / 128 Go', 'Taille écran — ex: 6,5 pouces', 'Batterie — ex: 5000 mAh', 'Connectivité — ex: 5G / WiFi 6 / NFC', 'Certification — ex: IP68, CE'],
        photoTip: 'Vues multiples : face · côté · ports · boîte d\'origine',
        badge: 'Référence fabricant requise',
    },
    "Pharmacie & Santé": {
        sizeKindDefault: 'none',
        attrs: ['Type de peau / usage', 'Volume ml ou poids g', 'Composition (INCI ou principes actifs)', 'Âge minimum / contre-indications', 'Certifications — ex: Bio, Vegan, CE'],
        photoTip: 'Photo emballage face + photo étiquette dos',
    },
    "Électroménager": {
        sizeKindDefault: 'none',
        attrs: ['Marque et modèle', 'Puissance — ex: 1800 W', 'Volume ou capacité — ex: 300 L', 'Dimensions H×L×P — ex: 85×60×60 cm', 'Classe énergétique — ex: A+++'],
        photoTip: 'Photo de face + photo porte ouverte si réfrigérateur / four',
    },
    "Maison & Déco": {
        sizeKindDefault: 'none',
        attrs: ['Dimensions H×L×P — ex: 80×120×45 cm', 'Poids — ex: 15 kg', 'Matière principale — ex: bois massif', 'Style — ex: moderne / africain', 'Montage requis — Oui / Non'],
        photoTip: 'Photo en situation + dimensions visibles ou schéma de cotes',
    },
    "Pâtisserie & Traiteur": {
        sizeKindDefault: 'none',
        attrs: ['Ingrédients principaux', 'Allergènes — ex: gluten, lait, œufs', 'Conservation — ex: 48h au frais', 'Délai de préparation — ex: 2 jours', 'Commande minimum'],
        photoTip: 'Photo appétissante en lumière naturelle',
    },
    "Alimentation & Boissons": {
        sizeKindDefault: 'none',
        attrs: ['Poids net g / Volume ml', 'Ingrédients et allergènes', 'DLC ou DDM', 'Origine / pays de production', 'Conservation — ex: 15°C, à l\'abri de l\'humidité'],
        photoTip: 'Photo face produit + photo étiquette dos complète',
        badge: 'DLC + ingrédients obligatoires',
    },
    "Auto & Moto": {
        sizeKindDefault: 'none',
        attrs: ['Marque véhicule compatible', 'Modèle et année — ex: Toyota Corolla 2018', 'Motorisation — ex: 1.6 L essence', 'Référence OEM (si pièce d\'origine)', 'Dimensions pièce — ex: Ø 25 mm'],
        photoTip: 'Photo pièce seule + photo montée sur véhicule si possible',
        badge: 'Compatibilité véhicule obligatoire',
    },
    "Bébé & Enfants": {
        sizeKindDefault: 'clothing',
        attrs: ['Tranche d\'âge — ex: 6-12 mois', 'Taille cm / Poids bébé kg', 'Matière et composition', 'Certification — ex: EN 71, CE, Sans BPA'],
        photoTip: 'Photo produit + photo étiquette certification',
        badge: 'Certification sécurité requise',
    },
    "Sport & Loisirs": {
        sizeKindDefault: 'clothing',
        attrs: ['Sport concerné — ex: Football, Running', 'Niveau — Débutant / Intermédiaire / Expert', 'Poids — ex: 850 g', 'Dimensions transport — ex: 60×30×15 cm'],
        photoTip: 'Photo produit seul + photo en situation d\'utilisation',
    },
    "Bijoux & Montres": {
        sizeKindDefault: 'ring',
        attrs: ['Matière — ex: Or 18K / Argent 925 / Acier inox', 'Pierre ou gemme (si applicable)', 'Poids — ex: 4,5 g', 'Longueur chaîne ou tour de poignet cm'],
        photoTip: 'Photo macro (gros plan détail) + photo portée',
        badge: 'Matière exacte obligatoire',
    },
    "Jouets & Jeux": {
        sizeKindDefault: 'none',
        attrs: ['Âge minimum — ex: 3+', 'Nombre de joueurs — ex: 2 à 6', 'Durée de jeu estimée — ex: 45 min', 'Certification — ex: EN 71, CE'],
        photoTip: 'Photo produit + photo contenu déballé',
        badge: 'Âge minimum obligatoire (réglementation)',
    },
    "Animalerie": {
        sizeKindDefault: 'none',
        attrs: ['Espèce cible — ex: Chien / Chat', 'Taille animal — ex: XS < 5 kg / M 10-20 kg', 'Âge animal — Chiot / Adulte / Senior', 'Composition si nourriture'],
        photoTip: 'Photo produit + photo animal portant l\'accessoire si applicable',
    },
    "Livres & Culture": {
        sizeKindDefault: 'none',
        attrs: ['Auteur(s)', 'Éditeur et année de parution', 'Nombre de pages', 'Langue — ex: Français / Lingala', 'ISBN — ex: 978-2-...'],
        photoTip: 'Couverture haute résolution (face)',
    },
    "Bricolage & Outillage": {
        sizeKindDefault: 'none',
        attrs: ['Puissance — ex: 750 W', 'Tension — ex: 18 V / 220 V', 'Couple — ex: 35 Nm', 'Dimensions — ex: Ø 13 mm perçage max', 'Certification — ex: CE, IP44'],
        photoTip: 'Photo technique + photo en situation d\'utilisation',
        badge: 'Certification CE obligatoire',
    },
    "Bagagerie & Voyage": {
        sizeKindDefault: 'none',
        attrs: ['Dimensions ext. H×L×P — ex: 70×45×28 cm', 'Volume — ex: 95 litres', 'Poids vide — ex: 3,2 kg', 'Conformité cabine IATA — Oui / Non (55×35×25 cm)'],
        photoTip: 'Photo fermée + photo ouverte intérieur',
    },
    "Services": {
        sizeKindDefault: 'none',
        attrs: ['Durée — ex: 1h30', 'Lieu d\'intervention — ex: À domicile / En boutique', 'Matériel inclus — Oui / Non', 'Zone géographique desservie'],
        photoTip: 'Photo illustrant la prestation ou le prestataire au travail',
    },
    "Fournitures & Bureau": {
        sizeKindDefault: 'none',
        attrs: ['Marque et référence', 'Dimensions — ex: A4 / 21×29,7 cm', 'Matière / composition', 'Quantité par lot / pack'],
        photoTip: 'Photo produit + photo du packaging',
    },
    "Agriculture & Élevage": {
        sizeKindDefault: 'none',
        attrs: ['Espèce / variété', 'Quantité — ex: 1 kg / lot de 50', 'Certification — ex: Bio, Non-OGM', 'Saison ou disponibilité'],
        photoTip: 'Photo produit en situation — champ, sac, animal',
    },
    "Matériaux & BTP": {
        sizeKindDefault: 'none',
        attrs: ['Dimensions — ex: 50×20×20 cm', 'Résistance / norme — ex: M+', 'Quantité par lot / palette', 'Marque et origine'],
        photoTip: 'Photo produit + photo mise en œuvre si disponible',
    },
}

/** Variantes recommandées par sous-catégorie — surcharge le sizeKindDefault de la catégorie parent */
const SUBCATEGORY_SIZE_KIND: Record<string, SizeKind> = {
    // Mode — Vêtements
    'Vêtements Femme': 'clothing',
    'Vêtements Homme': 'clothing',
    'Vêtements enfants': 'clothing',
    'Vêtements de sport': 'clothing',
    // Mode — Chaussures
    'Chaussures': 'shoes',
    // Bijoux
    'Bagues & Chevalières': 'ring',
    // Sans taille pertinente
    'Smartphones & Tablettes': 'none',
    'Ordinateurs & Laptops': 'none',
    'Accessoires Tech': 'none',
    'Audio & Casques': 'none',
    'TV & Écrans': 'none',
    'Consoles & Jeux vidéo': 'none',
    'Parfums': 'none',
    'Perruques & Mèches': 'none',
    'Sacs & Pochettes': 'none',
    'Cosmétiques & Maquillage': 'none',
}

const RE_PROPERTY_CONDITIONS = [
    'Neuf / récent',
    'Bon état',
    'À rénover',
    'En construction',
    'Autre / voir description',
] as const

const RE_LAND_LEGAL_OPTIONS = [
    'Titre foncier',
    'Arrêté',
    'Attestation de vente',
    'Titre / document en cours',
    'Non précisé — à vérifier avec l’annonceur',
] as const

/**
 * Photos de téléphone : souvent 5 à 15 Mo. Elles sont allégées automatiquement à l'envoi (~350 Ko),
 * donc on n'écarte que les fichiers vraiment énormes.
 */
const MAX_IMAGE_BYTES = 50 * 1024 * 1024

/** Safari / iOS : MIME parfois vide ou application/octet-stream malgré une photo valide */
function looksLikeImageFileByName(file: File): boolean {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'bmp'].includes(ext)
}

function validateImageFile(file: File | null): string | null {
    if (!file) return null
    const mimeOk = file.type.startsWith('image/')
    const octetStream = file.type === 'application/octet-stream' || file.type === ''
    if (!mimeOk && !(octetStream && looksLikeImageFileByName(file))) {
        return `« ${file.name} » n'est pas une image (types acceptés : JPG, PNG, WebP, GIF, HEIC…).`
    }
    if (file.size > MAX_IMAGE_BYTES) {
        const mb = (file.size / (1024 * 1024)).toFixed(1)
        return `« ${file.name} » fait ${mb} Mo (maximum 50 Mo). Reprenez la photo avec l'appareil photo, en qualité normale.`
    }
    return null
}

/** 1 tentative + 3 relances si l’action serveur expire (timeout). */
const CREATE_PRODUCT_MAX_ATTEMPTS = 4

/** Action serveur createProduct */
const CREATE_PRODUCT_TIMEOUT_MS = NETWORK_TIMEOUT_MS

/** getSession / refresh — ne pas couper trop tôt sur réseau lent */
const SESSION_VERIFY_TIMEOUT_MS = NETWORK_TIMEOUT_MS

const SESSION_RECOVER_SET_SESSION_TIMEOUT_MS = NETWORK_TIMEOUT_MS
const SESSION_RECOVER_GET_USER_TIMEOUT_MS = NETWORK_TIMEOUT_MS
const SESSION_SECOND_GETSESSION_TIMEOUT_MS = NETWORK_TIMEOUT_MS

/** Si le JWT expire dans plus de 2 min, on ne force pas refreshSession (moins d’appels réseau, moins de risques de blocage) */
const SESSION_REFRESH_ONLY_IF_EXPIRES_WITHIN_MS = 120_000

const LOGIN_REDIRECT = `/?redirect=${encodeURIComponent('/vendor/dashboard?tab=products')}`

const MSG_SLOW_UPLOAD =
    'Connexion très lente : l’envoi d’une image a dépassé le délai imparti (après une nouvelle tentative automatique). Réessayez avec le Wi‑Fi, des photos plus légères, ou plus tard.'

const MSG_SESSION_EXPIRED_RECONNECT = 'Session expirée, reconnexion en cours...'

const MSG_SLOW_CREATE_PRODUCT =
    'L’enregistrement du produit sur le serveur a pris trop de temps (connexion ou serveur lent). Réessayez dans un instant. Si le produit apparaît déjà dans votre liste, ne le publiez pas en double.'

const MSG_FRIENDLY_TECH =
    'Oups, une petite erreur technique est survenue. Nos équipes sont prévenues. Réessayez dans un instant.'

const UPLOAD_TIMEOUT_ERROR = '__UPLOAD_TIMEOUT__'

function isTimeoutError(e: unknown): boolean {
    return e instanceof Error && e.message === UPLOAD_TIMEOUT_ERROR
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
        const id = setTimeout(() => reject(new Error(UPLOAD_TIMEOUT_ERROR)), ms)
        promise.then(
            (v) => {
                clearTimeout(id)
                resolve(v)
            },
            (err) => {
                clearTimeout(id)
                reject(err)
            }
        )
    })
}

function sleep(ms: number) {
    return new Promise<void>((r) => setTimeout(r, ms))
}

/**
 * `createProduct` via Server Action : nouvelles tentatives uniquement sur timeout réseau (pas sur erreur métier renvoyée dans `{ error }`).
 */
async function callCreateProductWithRetries(
    payload: Parameters<typeof serverCreateProduct>[0],
): Promise<Awaited<ReturnType<typeof serverCreateProduct>>> {
    let last: unknown
    for (let attempt = 1; attempt <= CREATE_PRODUCT_MAX_ATTEMPTS; attempt++) {
        try {
            return await withTimeout(serverCreateProduct(payload), CREATE_PRODUCT_TIMEOUT_MS)
        } catch (e) {
            last = e
            if (!isTimeoutError(e)) throw e
            if (attempt >= CREATE_PRODUCT_MAX_ATTEMPTS) break
            const wait = 500 * attempt
            console.warn(
                `[AddProductForm] createProduct timeout — tentative ${attempt}/${CREATE_PRODUCT_MAX_ATTEMPTS}, attente ${wait}ms`,
            )
            await sleep(wait)
        }
    }
    throw last instanceof Error ? last : new Error(String(last))
}

function isJwtExpiredOrPermissionDenied(msg: string): boolean {
    const m = msg.toLowerCase()
    return (
        m.includes('jwt') ||
        m.includes('expired') ||
        m.includes('permission denied') ||
        m.includes('not authorized') ||
        m.includes('401') ||
        m.includes('403') ||
        m.includes('pgrst301') ||
        m.includes('invalid_grant')
    )
}

/** Erreurs retournées par @supabase/storage-js (nom approximatif selon version). */
function isStorageLikeError(e: unknown): boolean {
    if (!e || typeof e !== 'object') return false
    const o = e as Record<string, unknown>
    const name = String(o.name ?? '')
    if (name.includes('Storage')) return true
    if ('statusCode' in o && typeof o.statusCode === 'number') return true
    return false
}

/** Erreur PostgREST / insert produit (code 5 car. typique). */
function isPostgrestLikeObject(e: unknown): e is { message?: string; code?: string; details?: string; hint?: string } {
    if (!e || typeof e !== 'object') return false
    const c = (e as { code?: unknown }).code
    return typeof c === 'string' && /^[0-9A-Z]{5}$/.test(c)
}

type AuthGetSessionBundle = { data: { session: Session | null }; error: { message: string } | null }

/** Jetons persistés par @supabase/gotrue-js (clé typique sb-<ref>-auth-token) */
type PersistedSupabaseAuth = {
    access_token?: string
    refresh_token?: string
    expires_at?: number
    user?: { id?: string }
}

function readPersistedSupabaseAuthFromStorage(): PersistedSupabaseAuth | null {
    if (typeof window === 'undefined' || !window.localStorage) return null
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue
            const raw = localStorage.getItem(key)
            if (!raw) continue
            const j = JSON.parse(raw) as PersistedSupabaseAuth
            if (j?.access_token && j?.refresh_token) return j
        }
    } catch (e) {
        console.warn('[AddProductForm] lecture localStorage auth Supabase:', e)
    }
    return null
}

/**
 * Quand getSession() ne se résout jamais (locks, extensions, souci Cloudflare…),
 * réinjecter la session depuis le stockage local remet en général les bons headers sur storage.upload.
 */
async function recoverSessionAfterGetSessionHang(
    supabase: ReturnType<typeof getSupabaseBrowserClient>,
): Promise<Session | null> {
    const persisted = readPersistedSupabaseAuthFromStorage()
    if (persisted?.access_token && persisted?.refresh_token) {
        try {
            const { data, error } = (await withTimeout(
                supabase.auth.setSession({
                    access_token: persisted.access_token,
                    refresh_token: persisted.refresh_token,
                }),
                SESSION_RECOVER_SET_SESSION_TIMEOUT_MS,
            )) as { data: { session: Session | null }; error: { message: string } | null }
            if (error) {
                console.error('[AddProductForm] repli setSession:', error.message)
            } else if (data.session?.user?.id) {
                console.warn(
                    '[AddProductForm] Session réhydratée via setSession (getSession était bloqué / trop lent)',
                )
                return data.session
            }
        } catch (e: unknown) {
            if (isTimeoutError(e)) {
                console.error('[AddProductForm] repli setSession: timeout')
            } else {
                console.error('[AddProductForm] repli setSession:', e)
            }
        }
    } else {
        console.warn(
            '[AddProductForm] Pas de access_token + refresh_token dans localStorage — impossible setSession de repli',
        )
    }

    try {
        const { data, error } = (await withTimeout(
            supabase.auth.getUser(),
            SESSION_RECOVER_GET_USER_TIMEOUT_MS,
        )) as { data: { user: Session['user'] | null }; error: { message: string } | null }
        if (error) {
            console.warn('[AddProductForm] repli getUser:', error.message)
        }
        if (data.user?.id) {
            console.warn('[AddProductForm] getUser OK après échec getSession — nouvelle lecture getSession courte')
            try {
                const { data: d2 } = (await withTimeout(
                    supabase.auth.getSession(),
                    SESSION_SECOND_GETSESSION_TIMEOUT_MS,
                )) as AuthGetSessionBundle
                if (d2.session?.user?.id) return d2.session
            } catch {
                /* ignore */
            }
        }
    } catch (e: unknown) {
        if (isTimeoutError(e)) {
            console.error('[AddProductForm] repli getUser: timeout')
        } else {
            console.error('[AddProductForm] repli getUser:', e)
        }
    }

    return null
}

function logStorageOrPostgrestError(context: string, err: unknown) {
    if (isStorageLikeError(err)) {
        const o = err as Record<string, unknown>
        console.error(`[AddProductForm] StorageApiError — ${context}`, {
            message: o.message,
            name: o.name,
            statusCode: o.statusCode,
            error: o.error,
        })
        return
    }
    if (isPostgrestLikeObject(err)) {
        console.error(`[AddProductForm] PostgrestError — ${context}`, {
            message: err.message,
            code: err.code,
            details: err.details,
            hint: err.hint,
        })
        return
    }
}

/**
 * Avant upload : session locale + refresh JWT si bientôt expiré. Retourne l’UUID pour Storage (doit = auth.uid() pour RLS).
 * Toutes les lectures auth passent par un timeout pour éviter un spinner infini si le réseau ou Supabase ne répond pas.
 */
async function ensureSessionBeforePublish(
    supabase: ReturnType<typeof getSupabaseBrowserClient>,
    propSellerId?: string,
): Promise<{ userId: string } | { redirect: true }> {
    let initial: Session | null = null
    /** Après repli localStorage, le 2e getSession() peut aussi bloquer — on évite de rappeler inutilement */
    let skipSecondGetSession = false

    try {
        const { data, error: initErr } = (await withTimeout(
            supabase.auth.getSession(),
            SESSION_VERIFY_TIMEOUT_MS,
        )) as AuthGetSessionBundle
        if (initErr) {
            console.error('[AddProductForm] getSession (initial):', initErr.message)
        }
        initial = data.session
    } catch (e: unknown) {
        if (isTimeoutError(e)) {
            console.error(
                '[AddProductForm] getSession timeout (session gate) — repli setSession / getUser',
            )
            const recovered = await recoverSessionAfterGetSessionHang(supabase)
            if (recovered?.user?.id) {
                initial = recovered
                skipSecondGetSession = true
            } else {
                const fallbackId =
                    (propSellerId && propSellerId.trim()) ||
                    readPersistedSupabaseAuthFromStorage()?.user?.id ||
                    ''
                if (fallbackId) {
                    console.warn(
                        '[AddProductForm] getSession indisponible (timeout) — poursuite de la publication avec l’identifiant connu (réseau lent).',
                    )
                    return { userId: fallbackId }
                }
                console.warn(
                    '[AddProductForm] getSession timeout sans identifiant de secours — redirection connexion.',
                )
                window.location.href = LOGIN_REDIRECT
                return { redirect: true }
            }
        } else {
            throw e
        }
    }

    if (!initial?.user?.id) {
        window.location.href = LOGIN_REDIRECT
        return { redirect: true }
    }

    const expMs =
        typeof initial.expires_at === 'number' && Number.isFinite(initial.expires_at)
            ? initial.expires_at * 1000
            : null
    const shouldRefresh =
        expMs == null || expMs < Date.now() + SESSION_REFRESH_ONLY_IF_EXPIRES_WITHIN_MS

    // Après repli setSession, refreshSession peut rappeler des chemins qui re-bloquent — on évite si déjà réhydraté
    if (shouldRefresh && !skipSecondGetSession) {
        try {
            const { error: refErr } = (await withTimeout(
                supabase.auth.refreshSession(),
                SESSION_VERIFY_TIMEOUT_MS,
            )) as { error: { message: string } | null }
            if (refErr) {
                console.warn('[AddProductForm] refreshSession:', refErr.message)
            }
        } catch (e: unknown) {
            if (isTimeoutError(e)) {
                console.warn(
                    '[AddProductForm] refreshSession timeout — poursuite si le jeton en mémoire est encore valide',
                )
            } else {
                console.warn('[AddProductForm] refreshSession:', e)
            }
        }
    } else if (shouldRefresh && skipSecondGetSession) {
        console.warn(
            '[AddProductForm] refreshSession ignoré (session récupérée après timeout getSession — évite nouveau blocage)',
        )
    }

    let after: Session | null = initial
    if (!skipSecondGetSession) {
        try {
            const { data } = (await withTimeout(
                supabase.auth.getSession(),
                SESSION_SECOND_GETSESSION_TIMEOUT_MS,
            )) as AuthGetSessionBundle
            if (data.session?.user?.id) {
                after = data.session
            }
        } catch (e: unknown) {
            if (isTimeoutError(e)) {
                console.warn(
                    '[AddProductForm] getSession (after refresh) timeout — utilisation de la session déjà lue',
                )
            } else {
                throw e
            }
        }
    } else {
        console.warn(
            '[AddProductForm] 2e getSession ignoré (session obtenue via repli après blocage du 1er getSession)',
        )
    }

    const userId = after?.user?.id ?? initial.user.id
    const afterExp =
        typeof after?.expires_at === 'number' && Number.isFinite(after.expires_at)
            ? after.expires_at * 1000
            : null
    const tokenStillValid = afterExp == null || afterExp > Date.now() + 5_000

    if (!userId || !tokenStillValid) {
        window.location.href = LOGIN_REDIRECT
        return { redirect: true }
    }

    if (sellerIdPropMismatch(propSellerId, userId)) {
        console.warn('[AddProductForm] sellerId (prop) ≠ session.user.id — chemins Storage = session (RLS)')
    }

    return { userId }
}

/** Évite d’utiliser un sellerId obsolète passé en props si la session a changé. */
function sellerIdPropMismatch(propId: string | undefined, sessionId: string): boolean {
    return Boolean(propId && propId !== sessionId)
}

async function handleJwtOrPermissionRecovery(
    supabase: ReturnType<typeof getSupabaseBrowserClient>,
): Promise<void> {
    alert(MSG_SESSION_EXPIRED_RECONNECT)
    try {
        const { data, error } = (await withTimeout(
            supabase.auth.refreshSession(),
            SESSION_VERIFY_TIMEOUT_MS,
        )) as { data: { session: Session | null }; error: { message: string } | null }
        if (!error && data.session?.user) {
            alert('Session renouvelée. Vous pouvez réessayer de publier votre produit.')
            return
        }
    } catch (e: unknown) {
        if (isTimeoutError(e)) {
            console.warn('[AddProductForm] refreshSession timeout (récupération JWT) — déconnexion.')
        } else {
            console.warn('[AddProductForm] refreshSession:', e)
        }
    }
    try {
        await withTimeout(supabase.auth.signOut({ scope: 'local' }), 15_000)
    } catch {
        /* évite de bloquer indéfiniment si signOut rame */
    }
    window.location.href = LOGIN_REDIRECT
}

// ─── Aide « ? » + exemples (formulaire sur une seule page) ───────────────────

/** Libellé de champ + bouton « ? » qui affiche une aide avec exemple. */
function HelpLabel({
    label,
    help,
    htmlFor,
    required,
    recommended,
}: {
    label: string
    help?: ReactNode
    htmlFor?: string
    required?: boolean
    recommended?: boolean
}) {
    const [open, setOpen] = useState(false)
    return (
        <div className="mb-2">
            <div className="flex items-center gap-2">
                <label htmlFor={htmlFor} className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {label}
                    {required && <span className="text-orange-600" aria-hidden="true"> *</span>}
                    {recommended && <span className="ml-1 text-xs font-semibold text-slate-500 dark:text-slate-400">(conseillé)</span>}
                </label>
                {help && (
                    <button
                        type="button"
                        onClick={() => setOpen(o => !o)}
                        aria-expanded={open}
                        aria-label={`Aide et exemple : ${label}`}
                        className="p-1.5 -m-1 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                    >
                        <span
                            className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs font-black transition-colors ${open
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-blue-400 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                                }`}
                        >
                            ?
                        </span>
                    </button>
                )}
            </div>
            {open && help && (
                <div className="mt-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 text-[13px] leading-relaxed text-blue-900 dark:text-blue-100">
                    {help}
                </div>
            )}
        </div>
    )
}

const NAME_EXAMPLES: Record<string, string[]> = {
    'Mode & Beauté': ['Robe longue en pagne wax — taille M', 'Perruque brésilienne lisse 20 pouces', 'Baskets Nike Air Force 1 blanches'],
    'High-Tech': ['Samsung Galaxy A15 — 128 Go, noir', 'Écouteurs sans fil JBL Tune 510BT', 'Chargeur rapide USB-C 25 W'],
    'Électroménager': ['Réfrigérateur Hisense 205 L — neuf', 'Ventilateur sur pied Binatone 16 pouces', 'Mixeur Moulinex 1,5 L'],
    'Maison & Déco': ['Canapé 3 places en tissu gris', 'Matelas 2 places 140×190 cm', 'Rideaux occultants 2 pièces'],
    'Alimentation & Boissons': ['Sac de riz parfumé 25 kg', 'Huile de palme rouge 5 L', 'Pack de 6 jus de fruits 1 L'],
    'Bébé & Enfants': ['Body bébé coton — lot de 3, 6-12 mois', 'Poussette pliable légère', 'Lait infantile 1er âge 400 g'],
    'Pharmacie & Santé': ['Tensiomètre électronique bras', 'Savon antiseptique 250 ml', 'Vitamine C 1000 mg — 30 comprimés'],
    'Bijoux & Montres': ['Bague en argent 925 avec zircon', 'Montre Casio homme bracelet acier', 'Collier plaqué or 45 cm'],
    'Auto & Moto': ['Plaquettes de frein avant Toyota Corolla', 'Batterie auto 12 V 70 Ah', 'Casque moto intégral taille L'],
    'Sport & Loisirs': ['Ballon de football taille 5', 'Haltères 2 × 5 kg', 'Maillot de foot Diables Rouges'],
}

function nameExamples(category: string): string[] {
    return NAME_EXAMPLES[category] ?? ['Robe longue en pagne wax — taille M', 'Samsung Galaxy A15 — 128 Go, noir', 'Sac de riz parfumé 25 kg']
}

const DESCRIPTION_EXAMPLES: Record<string, string> = {
    'Mode & Beauté': 'Robe longue en pagne wax, 100 % coton, neuve. Coupe ajustée, fermeture éclair dans le dos. Idéale pour les cérémonies.',
    'High-Tech': 'Téléphone neuf, sous emballage. 128 Go, double SIM, batterie 5000 mAh. Livré avec chargeur et coque. Garantie 6 mois.',
    'Alimentation & Boissons': 'Riz parfumé de qualité, sac de 25 kg. Grains longs, cuisson rapide. Idéal pour la famille.',
    'Maison & Déco': 'Canapé 3 places neuf, tissu gris facile à nettoyer. Dimensions 200 × 85 cm. Livré monté.',
}

function descriptionExample(category: string): string {
    return DESCRIPTION_EXAMPLES[category]
        ?? 'Produit neuf, de bonne qualité. Ce qui est inclus : … Idéal pour … Disponible tout de suite.'
}

const SIZE_KIND_LABEL: Record<SizeKind, string> = {
    none: 'sans taille',
    clothing: 'tailles vêtements (XS à 3XL)',
    shoes: 'pointures (35 à 46)',
    ring: 'tours de doigt (48 à 62)',
}

/** Tailles les plus vendues, proposées en un clic selon le type et la sous-catégorie. */
function commonSizesFor(kind: SizeKind, subcategory: string): string[] {
    if (kind === 'clothing') return ['S', 'M', 'L', 'XL']
    if (kind === 'shoes') {
        if (/femme/i.test(subcategory)) return ['36', '37', '38', '39', '40', '41']
        if (/homme/i.test(subcategory)) return ['40', '41', '42', '43', '44', '45']
        return ['37', '38', '39', '40', '41', '42', '43', '44']
    }
    if (kind === 'ring') return ['50', '52', '54', '56', '58']
    return []
}

/** Le poids a son propre champ : on retire l'attribut « Poids — ex: … » des caractéristiques. */
function detailAttrsFor(category: string): string[] {
    return (CATEGORY_CONFIG[category]?.attrs ?? []).filter(a => !/^Poids\s+—/.test(a))
}

/** Catégories spécialisées (non visibles par un marketplace par défaut) */
const SPECIALIZED_CATEGORIES = ["Pâtisserie & Traiteur", "Alimentation & Boissons", "Immobilier"]

/** Catégories visibles selon la page / l'accès accordé */
const PAGE_CATEGORIES: Record<string, string[]> = {
    marketplace: Object.keys({
        "Mode & Beauté": 1, "High-Tech": 1, "Pharmacie & Santé": 1, "Électroménager": 1,
        "Maison & Déco": 1, "Auto & Moto": 1, "Bébé & Enfants": 1, "Sport & Loisirs": 1,
        "Services": 1, "Fournitures & Bureau": 1, "Agriculture & Élevage": 1,
        "Matériaux & BTP": 1, "Bijoux & Montres": 1, "Jouets & Jeux": 1,
        "Animalerie": 1, "Livres & Culture": 1, "Bricolage & Outillage": 1, "Bagagerie & Voyage": 1,
    }),
    patisserie: ["Pâtisserie & Traiteur"],
    restaurant: ["Alimentation & Boissons"],
    immobilier: ["Immobilier"],
    hotel:      ["Alimentation & Boissons", "Services"],
}

/** @deprecated — conservé pour rétro-compatibilité si vendor_pages absent */
const VENDOR_TYPE_CATEGORIES: Record<string, string[]> = {
    patisserie: ["Pâtisserie & Traiteur"],
    restaurant: ["Alimentation & Boissons"],
    immobilier: ["Immobilier"],
    hotel:      ["Alimentation & Boissons", "Services"],
}

export type AddProductFormProps = {
    sellerId?: string
    /** Si false, le bouton Publier reste désactivé avec message d’aide */
    isVendorAccount?: boolean
    /** Requis côté serveur pour createProduct */
    verificationStatus?: string | null
    /** Type de vendeur — rétro-compatibilité (remplacé par vendorPages) */
    vendorType?: string | null
    /** Pages auxquelles le vendeur a accès — pilote les catégories visibles */
    vendorPages?: string[] | null
    /** Plan d’abonnement — débloque la fonctionnalité de prix barré (pro/premium) */
    subscriptionPlan?: string | null
}

export default function AddProductForm({
    sellerId,
    isVendorAccount,
    verificationStatus,
    vendorType,
    vendorPages,
    subscriptionPlan,
}: AddProductFormProps) {
    /**
     * Anti-course / double envoi :
     * - `publishingLockRef` : verrou synchrone (avant le prochain rendu de `loading`), empêche deux clics rapides.
     * - `publishRunIdRef` : si une logique async devait se chevaucher, on n’applique plus le `finally` (UI) que pour le run courant.
     */
    const publishingLockRef = useRef(false)
    const publishRunIdRef = useRef(0)

    const [loading, setLoading] = useState(false)
    const [publishProgress, setPublishProgress] = useState(0)
    const [publishLabel, setPublishLabel] = useState('')
    const [imageHint, setImageHint] = useState<string | null>(null)

    // ── Modal campagne pub post-publication ──
    const [adModal, setAdModal] = useState<{ productId: string; productName: string; images: string[] } | null>(null)

    // Step 1: Infos de base
    const [name, setName] = useState('')
    const [selectedCategory, setSelectedCategory] = useState('')
    const [selectedSubcategory, setSelectedSubcategory] = useState('')
    const [description, setDescription] = useState('')

    // Step 2: Prix & Stock
    const [price, setPrice] = useState('')
    const [comparePrice, setComparePrice] = useState('')
    const [hasStock, setHasStock] = useState(false)
    const [stockQuantity, setStockQuantity] = useState('')

    // Step 3: Variantes (tailles prédéfinies + couleurs swatch uniquement)
    const [sizeKind, setSizeKind] = useState<SizeKind>('none')
    const [sizes, setSizes] = useState<string[]>([])
    const [selectedColors, setSelectedColors] = useState<string[]>([])

    const hasVariantsPayload = sizes.length > 0 || selectedColors.length > 0

    // Immobilier (étape 2 : prix / options ; étape 4 : localisation & juridique)
    const [reOfferType, setReOfferType] = useState<'vente' | 'location'>('vente')
    const [rePriceNegotiable, setRePriceNegotiable] = useState(false)
    const [rePriceOnRequest, setRePriceOnRequest] = useState(false)
    const [reCity, setReCity] = useState('')
    const [reDistrict, setReDistrict] = useState('')
    const [reStreet, setReStreet] = useState('')
    const [reSurfaceValue, setReSurfaceValue] = useState('')
    const [reSurfaceUnit, setReSurfaceUnit] = useState<'m2' | 'ares'>('m2')
    const [reRooms, setReRooms] = useState('')
    const [reBedrooms, setReBedrooms] = useState('')
    const [rePropertyCondition, setRePropertyCondition] = useState('')
    const [reLandLegalStatus, setReLandLegalStatus] = useState('')
    const [reLegalNotes, setReLegalNotes] = useState('')

    // Step 4: Détails
    const [features, setFeatures] = useState<string[]>([''])
    const [weight, setWeight] = useState('')
    const [weightUnit, setWeightUnit] = useState<'g' | 'kg'>('g')
    const detailAttrs = detailAttrsFor(selectedCategory)

    // Step 3: Guide des tailles (stocké dans listing_extras.size_guide côté serveur)
    type SizeGuideRow = { chest?: string; waist?: string; hips?: string; length?: string; foot?: string }
    const [sizeGuide, setSizeGuide] = useState<Record<string, SizeGuideRow>>({})
    const updateSizeGuide = (sz: string, field: keyof SizeGuideRow, val: string) =>
        setSizeGuide(prev => ({ ...prev, [sz]: { ...prev[sz], [field]: val } }))

    // Step 5: Images
    const [mainImage, setMainImage] = useState<File | null>(null)
    const [gallery, setGallery] = useState<(File | null)[]>([null, null, null, null, null])
    const [cropTarget, setCropTarget] = useState<{ slot: 'main' | number; file: File } | null>(null)
    // Studio photo
    const [studioOpen, setStudioOpen] = useState(false)
    const [studioFile, setStudioFile] = useState<File | null>(null)
    const [studioSlot, setStudioSlot] = useState<'main' | number>('main')
    /** Fallback si les props serveur (user.id) sont vides alors que la session navigateur existe */
    const [sessionUserId, setSessionUserId] = useState<string | null>(null)

    const supabase = useMemo(() => getSupabaseBrowserClient(), [])

    useEffect(() => {
        let cancelled = false
        const syncSessionUser = () => {
            void supabase.auth.getSession().then((res: { data: { session: Session | null } }) => {
                if (!cancelled) setSessionUserId(res.data.session?.user?.id ?? null)
            })
        }
        syncSessionUser()
        const { data: sub } = supabase.auth.onAuthStateChange(() => {
            syncSessionUser()
        })
        return () => {
            cancelled = true
            sub.subscription.unsubscribe()
        }
    }, [supabase])

    const isRealEstate = selectedCategory === IMMOBILIER_CATEGORY

    // Catégories filtrées selon les pages accessibles du vendeur
    const filteredChoix = (() => {
        // 1. Nouveau système : vendor_pages (tableau)
        if (vendorPages && vendorPages.length > 0) {
            const allowed = new Set<string>()
            vendorPages.forEach(page => {
                (PAGE_CATEGORIES[page] || []).forEach(c => allowed.add(c))
            })
            return Object.fromEntries(
                [...allowed].filter(cat => mesChoix[cat]).map(cat => [cat, mesChoix[cat]])
            )
        }
        // 2. Ancien système : vendor_type (rétro-compatibilité)
        if (vendorType && VENDOR_TYPE_CATEGORIES[vendorType]) {
            return Object.fromEntries(
                VENDOR_TYPE_CATEGORIES[vendorType]
                    .filter(cat => mesChoix[cat])
                    .map(cat => [cat, mesChoix[cat]])
            )
        }
        // 3. Par défaut : marketplace (exclut les catégories spécialisées)
        return Object.fromEntries(
            Object.entries(mesChoix).filter(([cat]) => !SPECIALIZED_CATEGORIES.includes(cat))
        )
    })()

    // Auto-sélectionner si une seule catégorie disponible
    useEffect(() => {
        const cats = Object.keys(filteredChoix)
        if (cats.length === 1 && !selectedCategory) {
            setSelectedCategory(cats[0])
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [vendorType])

    useEffect(() => {
        if (selectedCategory === IMMOBILIER_CATEGORY) {
            setHasStock(false)
            setStockQuantity('')
            setSizeKind('none')
            setSizes([])
            setSelectedColors([])
        } else if (selectedCategory) {
            const cfg = CATEGORY_CONFIG[selectedCategory]
            // Auto-sélectionner le type de taille recommandé pour la catégorie
            if (cfg?.sizeKindDefault) {
                setSizeKind(cfg.sizeKindDefault)
                setSizes([])
            }
            // Pré-initialiser les champs caractéristiques (seulement si tous vides)
            const attrsCount = detailAttrsFor(selectedCategory).length
            if (attrsCount) {
                setFeatures(prev => {
                    const allEmpty = prev.every(f => !f.trim())
                    return allEmpty ? Array(attrsCount).fill('') : prev
                })
            }
        }
    }, [selectedCategory])

    // Ajuste les variantes recommandées quand la sous-catégorie change
    useEffect(() => {
        if (!selectedSubcategory) return
        const override = SUBCATEGORY_SIZE_KIND[selectedSubcategory]
        if (override !== undefined) {
            setSizeKind(override)
            setSizes([])
        }
    }, [selectedSubcategory])

    const validationCtx: ProductFormValidationContext = {
        name,
        selectedCategory,
        selectedSubcategory,
        price,
        hasStock,
        stockQuantity,
        mainImage,
        gallery,
        isRealEstate,
        rePriceNegotiable,
        rePriceOnRequest,
        reCity,
        reDistrict,
        reStreet,
        reSurfaceValue,
        reSurfaceUnit,
        reRooms,
        reBedrooms,
        rePropertyCondition,
        reLandLegalStatus,
    }

    useEffect(() => {
        if (!imageHint) return
        const t = setTimeout(() => setImageHint(null), 8000)
        return () => clearTimeout(t)
    }, [imageHint])

    /** Prêt à publier — calcul synchrone (pas de useMemo) pour éviter tout piège TDZ / deps */
    const essentialChecklist = [
        { label: 'Photo', done: !!mainImage },
        { label: 'Nom', done: !!name.trim() },
        { label: 'Prix', done: validateProductStep(2, validationCtx) === null },
        { label: 'Catégorie', done: !!selectedCategory && !!selectedSubcategory },
    ]
    let publishReadiness: { ok: boolean; hints: string[] }
    {
        const hints: string[] = []
        const effectiveSellerId = sellerId?.trim() || sessionUserId?.trim()
        if (!effectiveSellerId) {
            hints.push('Session expirée ou incomplète — reconnectez-vous puis réessayez.')
        }
        if (isVendorAccount !== true) {
            hints.push('Votre compte doit être en mode vendeur pour mettre un produit en ligne.')
        }
        if (verificationStatus != null && verificationStatus !== 'verified') {
            hints.push('Terminez la vérification de votre boutique (menu Vérification) avant de publier.')
        }
        // Tout est sur une seule page : on vérifie toutes les parties obligatoires
        const missingEssential = essentialChecklist.some(i => !i.done)
        for (const s of [5, 1, 2, 4]) {
            const stepErr = validateProductStep(s, validationCtx)
            // Les manques « essentiels » sont déjà visibles dans la liste à cocher
            if (stepErr && (!missingEssential || s === 4)) hints.push(stepErr)
        }

        if (mainImage) {
            const im = validateImageFile(mainImage)
            if (im) hints.push(im)
        }
        for (let i = 0; i < gallery.length; i++) {
            const f = gallery[i]
            if (!f) continue
            const g = validateImageFile(f)
            if (g) hints.push(g)
        }
        publishReadiness = { ok: hints.length === 0 && !missingEssential, hints }
    }

    const setSizeKindAndReset = (kind: SizeKind) => {
        setSizeKind(kind)
        setSizes([])
    }

    const togglePresetSize = (s: string) => {
        setSizes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]))
    }

    const toggleVariantColor = (colorName: string) => {
        setSelectedColors((prev) =>
            prev.includes(colorName) ? prev.filter((c) => c !== colorName) : [...prev, colorName],
        )
    }

    // ===== FEATURES MANAGEMENT =====
    const updateFeature = (idx: number, val: string) => {
        const next = [...features]
        next[idx] = val
        setFeatures(next)
    }

    const addFeature = () => setFeatures([...features, ''])
    const removeFeature = (idx: number) => setFeatures(features.filter((_, index) => index !== idx))

    const reportTechnicalFailure = async (context: string, err: unknown) => {
        logStorageOrPostgrestError(context, err)

        if (err instanceof Error) {
            console.error(`[AddProductForm] Cause réelle — ${context}`, {
                message: err.message,
                name: err.name,
                stack: err.stack,
            })
        } else if (!isStorageLikeError(err) && !isPostgrestLikeObject(err)) {
            console.error(`[AddProductForm] Cause réelle — ${context}`, err)
        }

        if (isTimeoutError(err)) {
            alert(context === 'server_createProduct' ? MSG_SLOW_CREATE_PRODUCT : MSG_SLOW_UPLOAD)
            return
        }

        const msg =
            err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                  ? String((err as { message: unknown }).message)
                  : String(err)

        /**
         * Chaîne images (compression + POST `/api/upload`) : toujours afficher le message serveur réel.
         * Sinon des erreurs du type « Échec envoi image (500) » ou texte avec « policy » tombaient dans des branches
         * génériques / JWT sans explication utile.
         */
        const isImageUploadPipeline =
            context === 'compression_images' ||
            context === 'upload_image_principale' ||
            context === 'upload_galerie'

        if (isImageUploadPipeline) {
            const detail = msg.length > 520 ? `${msg.slice(0, 520)}…` : msg
            alert(
                `L’envoi des photos n’a pas abouti.\n\n${detail}\n\n` +
                    'Votre produit n’a pas été publié. Vérifiez votre connexion (Wi‑Fi si possible) puis appuyez à nouveau sur Publier.',
            )
            return
        }

        /**
         * Erreurs Cloudinary explicites (hors pipeline ci-dessus si jamais remontées ailleurs).
         */
        const looksLikeCloudinaryOrUploadConfig =
            /cloudinary|CLOUDINARY_|définissez CLOUDINARY|CLOUDINARY_URL/i.test(msg)

        if (looksLikeCloudinaryOrUploadConfig) {
            const detail = msg.length > 450 ? `${msg.slice(0, 450)}…` : msg
            alert(
                `Erreur d’envoi d’image (serveur).\n\n${detail}\n\n` +
                    'À vérifier sur Vercel → Environment Variables (ou .env.local) : CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET (voir .env.example). Un 401 Cloudinary indique en général des clés ou un cloud_name incorrects, pas votre session vendeur.',
            )
            return
        }

        if (
            isJwtExpiredOrPermissionDenied(msg) ||
            /permission denied|not authorized|\b403\b|\b401\b/i.test(msg)
        ) {
            await handleJwtOrPermissionRecovery(supabase)
            return
        }

        /** RLS / Storage Supabase — éviter le seul mot « policy » (faux positifs avec d’autres APIs). */
        if (
            /row-level security|row level security|violates row-level|\brls\b|storage api|storage\.from|new row violates/i.test(
                msg,
            )
        ) {
            alert(
                'Accès refusé côté base de données ou stockage. Vérifiez votre connexion ou reconnectez-vous.',
            )
            return
        }

        console.error('[AddProductForm] DEBUG (non classé):', err)
        alert(MSG_FRIENDLY_TECH)
    }

    const isActionableServerMessage = (msg: string) => {
        const m = msg.toLowerCase()
        return (
            m.includes('vérifi') ||
            m.includes('verification') ||
            m.includes('limite') ||
            m.includes('abonnement') ||
            m.includes('plan') ||
            m.includes('connecté') ||
            m.includes('non connecté') ||
            m.includes('reconnectez') ||
            m.includes('session') ||
            m.includes('incohérent') ||
            m.includes('expirée') ||
            m.includes('expired')
        )
    }

    // ===== SUBMIT =====
    const handleSubmit = async () => {
        if (loading || publishingLockRef.current) return
        if (!publishReadiness.ok) {
            const first = publishReadiness.hints[0]
            if (first) setImageHint(first)
            return
        }

        publishingLockRef.current = true
        const runId = ++publishRunIdRef.current
        /** Si `runId` ne correspond plus au ref, un autre envoi a pris le relais — ne pas toucher à l’UI globale. */
        const ownsPublishUi = () => publishRunIdRef.current === runId

        setLoading(true)
        setPublishProgress(5)

        try {
            setPublishLabel('Vérification de la session…')
            const gate = await ensureSessionBeforePublish(supabase, sellerId)
            if (!ownsPublishUi()) return
            if ('redirect' in gate) {
                return
            }
            const storageUserId = gate.userId

            setPublishLabel('Préparation…')

            // ── Photos : compression + envoi direct à Cloudinary (2 à la fois, 1 si réseau faible) ─────
            const galleryIndexed = gallery.filter((f): f is File => f !== null)
            const filesToSend = [mainImage!, ...galleryIndexed]
            setPublishProgress(10)
            setPublishLabel(`Envoi des photos… 0/${filesToSend.length}`)

            let mainUrl: string
            const galleryUrls: string[] = []
            try {
                let notice: string | null = null
                let last = { fraction: 0, done: 0, total: filesToSend.length }
                const showLabel = () => {
                    const base = `Envoi des photos… ${last.done}/${last.total} · ${Math.round(last.fraction * 100)} %`
                    setPublishLabel(notice ? `${notice} · ${last.done}/${last.total} photo${last.total > 1 ? 's' : ''} envoyée${last.done > 1 ? 's' : ''}` : base)
                }
                const urls = await uploadImages(
                    filesToSend,
                    (fraction, done, total) => {
                        if (!ownsPublishUi()) return
                        last = { fraction, done, total }
                        setPublishProgress(10 + Math.round(fraction * 70))
                        showLabel()
                    },
                    message => {
                        if (!ownsPublishUi()) return
                        notice = message
                        showLabel()
                    },
                )
                if (!ownsPublishUi()) return
                mainUrl = urls[0]
                galleryUrls.push(...urls.slice(1))
            } catch (e: unknown) {
                await reportTechnicalFailure('upload_galerie', e)
                return
            }

            setPublishProgress(82)
            setPublishLabel('Enregistrement du produit…')

            const publishAsRealEstate = selectedCategory === IMMOBILIER_CATEGORY
            const isPremiumPlan = subscriptionPlan === 'pro' || subscriptionPlan === 'premium'
            const parsedPrice = parseInt(price, 10)
            let priceToSend = Number.isFinite(parsedPrice) ? parsedPrice : 0
            if (publishAsRealEstate) {
                if (rePriceOnRequest || (rePriceNegotiable && (!priceToSend || priceToSend < 100))) {
                    priceToSend = 0
                }
            }

            const surfaceNum = parseFloat(reSurfaceValue.replace(',', '.'))
            // Étape 4 « Détails » : enregistrés avec le produit (affichés sous le titre de la fiche)
            const productDetails = buildProductDetails(features, detailAttrs)
            // Poids : champ dédié, enregistré comme une caractéristique « Poids » (affichée sur la fiche)
            const weightNum = parseFloat(weight.replace(',', '.'))
            if (
                Number.isFinite(weightNum) && weightNum > 0 &&
                !productDetails.some(d => /^poids$/i.test(d.label))
            ) {
                productDetails.unshift({ label: 'Poids', value: `${weight.replace('.', ',')} ${weightUnit}` })
                if (productDetails.length > 12) productDetails.length = 12
            }
            const listingExtrasPayload = publishAsRealEstate
                ? buildListingExtrasV1({
                      offerType: reOfferType,
                      priceNegotiable: rePriceNegotiable,
                      priceOnRequest: rePriceOnRequest,
                      city: reCity,
                      district: reDistrict,
                      street: reStreet.trim() || undefined,
                      surfaceValue:
                          Number.isFinite(surfaceNum) && surfaceNum > 0 ? surfaceNum : undefined,
                      surfaceUnit: reSurfaceUnit,
                      rooms: reRooms.trim() !== '' ? parseInt(reRooms, 10) : undefined,
                      bedrooms: reBedrooms.trim() !== '' ? parseInt(reBedrooms, 10) : undefined,
                      propertyCondition: rePropertyCondition,
                      landLegalStatus: reLandLegalStatus,
                      legalNotes: reLegalNotes.trim() || undefined,
                  })
                : undefined

            let result: Awaited<ReturnType<typeof serverCreateProduct>>
            try {
                result = await callCreateProductWithRetries({
                    name,
                    price: priceToSend,
                    description,
                    category: selectedCategory,
                    subcategory: selectedSubcategory,
                    img: mainUrl,
                    images_gallery: galleryUrls,
                    has_stock: publishAsRealEstate ? false : hasStock,
                    stock_quantity: publishAsRealEstate ? 0 : hasStock ? parseInt(stockQuantity, 10) : 0,
                    has_variants: publishAsRealEstate ? false : hasVariantsPayload,
                    sizes: publishAsRealEstate || !hasVariantsPayload ? [] : sizes,
                    colors: publishAsRealEstate || !hasVariantsPayload ? [] : selectedColors,
                    listing_extras: {
                        ...(listingExtrasPayload as Record<string, unknown> | undefined ?? {}),
                        ...(Object.keys(sizeGuide).length > 0 ? { size_guide: sizeGuide } : {}),
                        ...(!publishAsRealEstate && productDetails.length > 0 ? { details: productDetails } : {}),
                    },
                    compare_price: !publishAsRealEstate && isPremiumPlan && comparePrice
                        ? parseInt(comparePrice, 10)
                        : null,
                    expected_seller_id: storageUserId,
                })
                if (!ownsPublishUi()) return
            } catch (e: unknown) {
                await reportTechnicalFailure('server_createProduct', e)
                return
            }

            if ('error' in result && result.error) {
                const diag = result.diagnostic
                console.error('[AddProductForm] PostgrestError — createProduct (réponse serveur)', {
                    message: result.error,
                    code: diag?.code,
                    details: diag?.details,
                    hint: diag?.hint,
                })
                if (
                    isJwtExpiredOrPermissionDenied(result.error) ||
                    (diag?.code && isJwtExpiredOrPermissionDenied(String(diag.code)))
                ) {
                    await handleJwtOrPermissionRecovery(supabase)
                    return
                }
                if (isActionableServerMessage(result.error)) {
                    alert(result.error)
                } else {
                    alert(MSG_FRIENDLY_TECH)
                }
                return
            }

            setPublishProgress(95)
            setPublishLabel('Finalisation…')
            // Ne pas bloquer la redirection si revalidatePath rame (évite spinner infini côté client)
            void revalidateProducts().catch((revErr) => {
                console.error('[AddProductForm] revalidateProducts:', revErr)
            })

            setPublishProgress(100)
            setPublishLabel('Terminé !')

            // Ouvrir le modal pub (non-bloquant, remplace l'alert)
            if ('product' in result && result.product) {
                const p = result.product as any
                const allImages = [p.img, ...(p.images_gallery || [])].filter(Boolean) as string[]
                setAdModal({ productId: p.id, productName: p.name || name, images: allImages })
            } else {
                window.location.href = '/vendor/dashboard?tab=products'
            }
        } finally {
            // Déverrouiller et réinitialiser la barre uniquement pour l’envoi actif (évite d’écraser un 2e envoi).
            if (ownsPublishUi()) {
                publishingLockRef.current = false
                setLoading(false)
                setPublishProgress(0)
                setPublishLabel('')
            }
        }
    }

    return (
        <>
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {/* En-tête */}
            <div className="px-5 py-5 md:px-8 border-b border-slate-100 dark:border-slate-800">
                <h2 className="text-xl font-black text-slate-900 dark:text-white">Mettre un produit en ligne</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Remplissez l’essentiel (photo, nom, prix, catégorie) puis publiez. Le reste est facultatif.
                    Touchez <span className="inline-flex w-5 h-5 rounded-full border-2 border-blue-400 text-blue-600 text-[11px] font-black items-center justify-center align-middle">?</span> pour voir un exemple.
                </p>
            </div>

            <div className="p-5 md:p-8 space-y-8" aria-busy={loading} data-publish-in-progress={loading || undefined}>
                {/* ===== 1. PHOTOS ===== */}
                <section className="space-y-4" aria-labelledby="sec-photos">
                    <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-orange-500 text-white text-sm font-black flex items-center justify-center shrink-0">1</span>
                        <h3 id="sec-photos" className="text-lg font-black text-slate-900 dark:text-white">Photos</h3>
                    </div>
                    <HelpLabel
                        label="Photo principale"
                        required
                        help={
                            <>
                                <p>C’est la photo que les clients voient en premier. Prenez-la :</p>
                                <ul className="mt-1.5 space-y-1 list-disc list-inside">
                                    <li>à la lumière du jour, près d’une fenêtre ;</li>
                                    <li>sur un fond uni (mur blanc, drap, carton) ;</li>
                                    <li>de face, le produit bien au centre.</li>
                                </ul>
                                <p className="mt-1.5">Ajoutez ensuite d’autres angles : dos, côté, détail, étiquette.</p>
                                {selectedCategory && CATEGORY_CONFIG[selectedCategory]?.photoTip && (
                                    <p className="mt-1.5 font-bold">Pour « {selectedCategory} » : {CATEGORY_CONFIG[selectedCategory].photoTip}</p>
                                )}
                            </>
                        }
                    />
                    {imageHint && (
                        <p role="alert" className="text-sm font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3 py-2">
                            {imageHint}
                        </p>
                    )}
                        {/* Main image */}
                        <div>
                            <div className="aspect-[4/5] w-full max-w-[220px] rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden bg-slate-50 dark:bg-slate-800 relative">
                                {mainImage ? (
                                    <>
                                        <FilePreview file={mainImage} className="w-full h-full object-cover" alt="principale" />
                                        <button
                                            type="button"
                                            onClick={() => setMainImage(null)}
                                            className="absolute top-3 right-3 w-8 h-8 bg-red-500 text-white rounded-full flex items-center justify-center shadow-lg hover:bg-red-600"
                                        >
                                            <X size={14} />
                                        </button>
                                        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => setCropTarget({ slot: 'main', file: mainImage })}
                                                className="min-h-[32px] px-3 py-1.5 bg-orange-500 text-white rounded-xl text-[10px] font-black uppercase flex items-center gap-1 hover:bg-orange-600 transition-colors cursor-pointer"
                                            >
                                                <Crop size={12} /> Recadrer
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => { setStudioFile(mainImage); setStudioSlot('main'); setStudioOpen(true) }}
                                                className="min-h-[32px] px-3 py-1.5 bg-black/70 text-white rounded-xl text-[10px] font-black uppercase flex items-center gap-1 hover:bg-black/90 transition-colors cursor-pointer"
                                            >
                                                <Camera size={12} /> Studio
                                            </button>
                                        </div>
                                    </>
                                ) : (
                                    <label className="absolute inset-0 flex flex-col items-center justify-center gap-2 cursor-pointer p-4 text-center hover:bg-orange-50/60 dark:hover:bg-slate-700/40 transition-colors">
                                        <Upload size={32} className="text-orange-500" aria-hidden="true" />
                                        <span className="text-sm font-black text-slate-700 dark:text-slate-200">Ajouter la photo principale</span>
                                        <span className="text-xs text-slate-500 dark:text-slate-400">Prendre une photo ou choisir dans la galerie · allégée automatiquement</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            disabled={loading}
                                            onChange={(e) => {
                                                const f = e.target.files?.[0] || null
                                                const err = validateImageFile(f)
                                                if (err) {
                                                    setImageHint(err)
                                                    e.target.value = ''
                                                    return
                                                }
                                                setMainImage(f)
                                                if (f) setCropTarget({ slot: 'main', file: f })
                                                e.target.value = ''
                                            }}
                                            className="hidden"
                                        />
                                    </label>
                                )}
                            </div>
                        </div>

                    {/* Kit pour améliorer les photos */}
                    <div className="p-4 rounded-2xl bg-orange-50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/50 flex gap-3">
                        <Camera size={22} className="text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 text-sm text-slate-700 dark:text-slate-300 space-y-1">
                            <p className="font-black text-orange-700 dark:text-orange-300">Améliorer vos photos</p>
                            <p>Après avoir ajouté une photo, deux boutons apparaissent dessus :</p>
                            <p><Crop size={13} className="inline -mt-0.5 text-orange-600" aria-hidden="true" /> <strong>Recadrer</strong> : centre le produit au bon format pour le site.</p>
                            <p><Camera size={13} className="inline -mt-0.5 text-orange-600" aria-hidden="true" /> <strong>Studio</strong> : ajoute des flèches de dimensions ou un texte (ex : « 60 cm », « Neuf »).</p>
                        </div>
                    </div>

                    <HelpLabel
                        label={`Autres photos (${gallery.filter(Boolean).length}/5)`}
                        help={
                            <p>3 photos de plus suffisent souvent : une de dos, une de côté, un gros plan (tissu, écran, étiquette). Plus les clients voient, plus ils achètent.</p>
                        }
                    />
                            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                                {gallery.map((file, i) => (
                                    <div key={i} className="aspect-[4/5] rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center relative bg-slate-50 dark:bg-slate-800 overflow-hidden">
                                        {file ? (
                                            <>
                                                <FilePreview file={file} className="w-full h-full object-cover" alt={`gallery-${i}`} />
                                                <button
                                                    type="button"
                                                    onClick={() => { const n = [...gallery]; n[i] = null; setGallery(n) }}
                                                    className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center text-[10px]"
                                                >
                                                    <X size={10} />
                                                </button>
                                                <div className="absolute bottom-1 inset-x-1 flex justify-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => setCropTarget({ slot: i, file })}
                                                        className="w-7 h-7 bg-orange-500 text-white rounded-lg flex items-center justify-center hover:bg-orange-600 cursor-pointer"
                                                        aria-label="Recadrer"
                                                        title="Recadrer"
                                                    >
                                                        <Crop size={12} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => { setStudioFile(file); setStudioSlot(i); setStudioOpen(true) }}
                                                        className="w-7 h-7 bg-black/70 text-white rounded-lg flex items-center justify-center hover:bg-black/90 cursor-pointer"
                                                        aria-label="Studio photo"
                                                        title="Studio photo"
                                                    >
                                                        <Camera size={12} />
                                                    </button>
                                                </div>
                                            </>
                                        ) : (
                                            <label className="flex flex-col items-center gap-1 cursor-pointer">
                                                <span className="text-xl text-slate-300">+</span>
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    disabled={loading}
                                                    onChange={(e) => {
                                                        const f = e.target.files?.[0] || null
                                                        const err = validateImageFile(f)
                                                        if (err) {
                                                            setImageHint(err)
                                                            e.target.value = ''
                                                            return
                                                        }
                                                        const n = [...gallery]
                                                        n[i] = f
                                                        setGallery(n)
                                                    }}
                                                    className="hidden"
                                                />
                                            </label>
                                        )}
                                    </div>
                                ))}
                            </div>
                </section>

                {/* ===== 2. L'ESSENTIEL ===== */}
                <section className="space-y-6 max-w-xl" aria-labelledby="sec-essentiel">
                    <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-orange-500 text-white text-sm font-black flex items-center justify-center shrink-0">2</span>
                        <h3 id="sec-essentiel" className="text-lg font-black text-slate-900 dark:text-white">L’essentiel</h3>
                    </div>

                    <div>
                        <HelpLabel
                            htmlFor="ap-name"
                            label="Nom du produit"
                            required
                            help={
                                <>
                                    <p>Dites ce que c’est + la marque ou le modèle + un détail utile.</p>
                                    <p className="mt-1.5 font-bold">Exemples :</p>
                                    <ul className="mt-1 space-y-1 list-disc list-inside">
                                        {nameExamples(selectedCategory).map((ex) => <li key={ex}>{ex}</li>)}
                                    </ul>
                                </>
                            }
                        />
                        <input
                            id="ap-name"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            placeholder={
                                isRealEstate
                                    ? 'Ex : Terrain 500 m² — Bacongo, Brazzaville'
                                    : `Ex : ${nameExamples(selectedCategory)[0]}`
                            }
                            className="w-full p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 text-base text-slate-900 dark:text-white outline-none border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-orange-400 focus:border-orange-400"
                        />
                    </div>

                        {isRealEstate && (
                            <div className="p-5 bg-amber-50 dark:bg-amber-950/20 rounded-2xl border border-amber-200 dark:border-amber-800/40 space-y-4">
                                <span className="text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 tracking-widest">
                                    Type d’offre
                                </span>
                                <div className="flex flex-wrap gap-2">
                                    {(['vente', 'location'] as const).map((t) => (
                                        <button
                                            key={t}
                                            type="button"
                                            onClick={() => setReOfferType(t)}
                                            className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase transition-all ${
                                                reOfferType === t
                                                    ? 'bg-orange-500 text-white shadow-md'
                                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600'
                                            }`}
                                        >
                                            {t === 'vente' ? 'Vente' : 'Location'}
                                        </button>
                                    ))}
                                </div>
                                <label className="flex items-center gap-3 cursor-pointer text-sm font-bold text-slate-700 dark:text-slate-200">
                                    <input
                                        type="checkbox"
                                        checked={rePriceNegotiable}
                                        onChange={(e) => {
                                            setRePriceNegotiable(e.target.checked)
                                            if (e.target.checked) setRePriceOnRequest(false)
                                        }}
                                        className="w-4 h-4 rounded border-slate-300 text-orange-500"
                                    />
                                    Prix négociable / à débattre
                                </label>
                                <label className="flex items-center gap-3 cursor-pointer text-sm font-bold text-slate-700 dark:text-slate-200">
                                    <input
                                        type="checkbox"
                                        checked={rePriceOnRequest}
                                        onChange={(e) => {
                                            setRePriceOnRequest(e.target.checked)
                                            if (e.target.checked) {
                                                setRePriceNegotiable(false)
                                                setPrice('0')
                                            }
                                        }}
                                        className="w-4 h-4 rounded border-slate-300 text-orange-500"
                                    />
                                    Prix sur demande (masque le montant sur la fiche)
                                </label>
                            </div>
                        )}

                    <div>
                        <HelpLabel
                            htmlFor="ap-price"
                            label={isRealEstate && (rePriceOnRequest || rePriceNegotiable) ? 'Prix (FCFA) — facultatif si négociable / sur demande' : 'Prix (FCFA)'}
                            required={!(isRealEstate && (rePriceOnRequest || rePriceNegotiable))}
                            help={
                                <>
                                    <p>Le prix d’un article, en FCFA, <strong>sans</strong> la livraison (elle est ajoutée automatiquement au moment de la commande).</p>
                                    <p className="mt-1.5">Écrivez seulement les chiffres, sans espace ni point. Ex : <strong>15000</strong> pour 15 000 FCFA.</p>
                                </>
                            }
                        />
                        <div className="relative">
                            <input
                                id="ap-price"
                                type="number"
                                inputMode="numeric"
                                value={price}
                                onChange={e => setPrice(e.target.value)}
                                placeholder={isRealEstate ? '0 ou montant' : 'Ex : 15000'}
                                disabled={isRealEstate && rePriceOnRequest}
                                className="w-full p-4 pr-20 rounded-2xl bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-orange-400 focus:border-orange-400 text-2xl font-black disabled:opacity-50"
                            />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 font-black text-sm">FCFA</span>
                        </div>
                        {parseInt(price, 10) >= 100 && !(isRealEstate && rePriceOnRequest) && (
                            <p className="text-xs text-green-700 dark:text-green-400 font-bold mt-2">
                                Les clients verront : {formatNumber(parseInt(price, 10))} FCFA
                            </p>
                        )}
                    </div>

                        {!isRealEstate && (
                        <div className="p-5 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 space-y-4">
                            <label className="flex items-center justify-between cursor-pointer">
                                <div>
                                    <span className="text-sm font-bold text-slate-700 dark:text-slate-200">Gérer le stock</span>
                                    <p className="text-[10px] text-slate-400 font-bold mt-0.5">
                                    {hasStock ? 'Suivi automatique — alerte si rupture de stock.' : 'Produit proposé sans limite de quantité.'}
                                </p>
                                </div>
                                <div className={`w-12 h-7 rounded-full transition-colors relative cursor-pointer ${hasStock ? 'bg-green-500' : 'bg-slate-300 dark:bg-slate-600'}`} onClick={() => setHasStock(!hasStock)}>
                                    <div className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${hasStock ? 'translate-x-5' : 'translate-x-0.5'}`} />
                                </div>
                            </label>

                            {hasStock && (
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">Quantité en stock</label>
                                    <input
                                        type="number"
                                        value={stockQuantity}
                                        onChange={e => setStockQuantity(e.target.value)}
                                        placeholder="Ex: 15"
                                        className="w-full p-4 rounded-2xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-green-400 border border-green-200 dark:border-green-800"
                                    />
                                </div>
                            )}
                        </div>
                        )}

                    <div>
                        <HelpLabel
                            label="Catégorie"
                            required
                            help={
                                <>
                                    <p>Elle aide les clients à trouver votre produit. Elle nous permet aussi de vous proposer les bonnes tailles et les bonnes caractéristiques.</p>
                                    <p className="mt-1.5">Ex : une robe → <strong>Mode & Beauté › Vêtements Femme</strong> ; un téléphone → <strong>High-Tech › Smartphones & Tablettes</strong>.</p>
                                </>
                            }
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <select
                                aria-label="Catégorie"
                                value={selectedCategory}
                                onChange={e => { setSelectedCategory(e.target.value); setSelectedSubcategory('') }}
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-orange-400 text-base font-bold cursor-pointer"
                            >
                                <option value="">— Catégorie —</option>
                                {Object.keys(filteredChoix).map(c => (
                                    <option key={c} value={c}>{c}</option>
                                ))}
                            </select>
                            <select
                                aria-label="Sous-catégorie"
                                value={selectedSubcategory}
                                onChange={e => setSelectedSubcategory(e.target.value)}
                                disabled={!selectedCategory}
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-none border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-orange-400 text-base font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <option value="">{selectedCategory ? '— Sous-catégorie —' : '— Catégorie d’abord —'}</option>
                                {selectedCategory && filteredChoix[selectedCategory]?.map(sc => (
                                    <option key={sc} value={sc}>{sc}</option>
                                ))}
                            </select>
                        </div>
                        {selectedCategory && CATEGORY_CONFIG[selectedCategory]?.badge && (
                            <p className="mt-2 flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                <Check size={12} aria-hidden="true" />
                                Conseil : {CATEGORY_CONFIG[selectedCategory].badge}
                            </p>
                        )}
                    </div>

                    <div>
                        <HelpLabel
                            htmlFor="ap-desc"
                            label="Description"
                            recommended
                            help={
                                <>
                                    <p>En 2 ou 3 phrases : ce que c’est, l’état (neuf / occasion), ce qui est inclus, pour qui.</p>
                                    <p className="mt-1.5 font-bold">Exemple :</p>
                                    <p className="mt-1 italic">{descriptionExample(selectedCategory)}</p>
                                </>
                            }
                        />
                        <textarea
                            id="ap-desc"
                            value={description}
                            onChange={e => setDescription(e.target.value)}
                            rows={4}
                            placeholder="Ce que c’est, l’état, ce qui est inclus…"
                            className="w-full p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 text-base text-slate-900 dark:text-white outline-none border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-orange-400 focus:border-orange-400 resize-none"
                        />
                    </div>
                </section>

                {/* ===== 3. DÉTAILS FACULTATIFS ===== */}
                <section className="space-y-3 max-w-xl" aria-labelledby="sec-plus">
                    <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-black flex items-center justify-center shrink-0">3</span>
                        <h3 id="sec-plus" className="text-lg font-black text-slate-900 dark:text-white">Ajouter plus de détails <span className="text-sm font-semibold text-slate-500">(facultatif)</span></h3>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-400">Un produit bien détaillé rassure et se vend mieux. Touchez une ligne pour l’ouvrir.</p>

                    {!isRealEstate && (
                        <details className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 open:shadow-sm">
                            <summary className="flex items-center gap-3 p-4 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
                                <Palette size={18} className="text-orange-500 shrink-0" aria-hidden="true" />
                                <span className="flex-1 min-w-0">
                                    <span className="block font-bold text-slate-900 dark:text-white">Tailles et couleurs</span>
                                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                                        {sizes.length + selectedColors.length > 0
                                            ? `${sizes.length} taille(s), ${selectedColors.length} couleur(s) choisie(s)`
                                            : sizeKind !== 'none'
                                                ? `Suggéré : ${SIZE_KIND_LABEL[sizeKind]}`
                                                : 'Si votre produit existe en plusieurs tailles ou couleurs'}
                                    </span>
                                </span>
                                <ChevronDown size={18} className="text-slate-400 transition-transform group-open:rotate-180 shrink-0" aria-hidden="true" />
                            </summary>
                            <div className="px-4 pb-5 space-y-6">
                                {sizeKind !== 'none' && (selectedSubcategory || selectedCategory) && (
                                    <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-sm text-emerald-800 dark:text-emerald-300 space-y-2">
                                        <p>
                                            <strong>Tailles suggérées</strong> pour « {selectedSubcategory || selectedCategory} » : {SIZE_KIND_LABEL[sizeKind]}.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => setSizes(commonSizesFor(sizeKind, selectedSubcategory))}
                                            className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black hover:bg-emerald-700 cursor-pointer transition-colors"
                                        >
                                            Cocher les tailles courantes ({commonSizesFor(sizeKind, selectedSubcategory).join(', ')})
                                        </button>
                                    </div>
                                )}
                        {/* Tailles : type puis cases prédéfinies */}
                        {!isRealEstate && (
                        <>
                        <div className="p-5 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 space-y-4">
                            <HelpLabel
                                label="Tailles"
                                help={
                                    <>
                                        <p>Choisissez le type de taille, puis cochez <strong>seulement</strong> les tailles que vous avez vraiment. Le client choisira la sienne en commandant.</p>
                                        <p className="mt-1.5">Ex : vous avez cette robe en M et L → cochez M et L. Pour un téléphone ou un sac → « Sans taille ».</p>
                                    </>
                                }
                            />
                            <div className="flex flex-wrap gap-2">
                                {([
                                    { kind: 'none' as const, label: 'Sans taille' },
                                    { kind: 'clothing' as const, label: 'Vêtements (XS→3XL)' },
                                    { kind: 'shoes' as const, label: 'Chaussures (EU)' },
                                    { kind: 'ring' as const, label: 'Bague (tour doigt)' },
                                ]).map(({ kind, label }) => (
                                    <button
                                        key={kind}
                                        type="button"
                                        onClick={() => setSizeKindAndReset(kind)}
                                        className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase transition-all ${sizeKind === kind
                                            ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20'
                                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600 hover:border-orange-300'
                                            }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            {sizeKind === 'clothing' && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {CLOTHING_SIZES.map((s) => {
                                        const on = sizes.includes(s)
                                        return (
                                            <button
                                                key={s}
                                                type="button"
                                                onClick={() => togglePresetSize(s)}
                                                className={`min-w-[48px] h-11 px-3 rounded-xl text-sm font-black transition-all ${on
                                                    ? 'bg-orange-500 text-white ring-2 ring-orange-300 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-800'
                                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-2 border-slate-200 dark:border-slate-600 hover:border-orange-400'
                                                    }`}
                                            >
                                                {s}
                                            </button>
                                        )
                                    })}
                                </div>
                            )}
                            {sizeKind === 'shoes' && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {SHOE_SIZES.map((s) => {
                                        const on = sizes.includes(s)
                                        return (
                                            <button
                                                key={s}
                                                type="button"
                                                onClick={() => togglePresetSize(s)}
                                                className={`min-w-[48px] h-11 px-3 rounded-xl text-sm font-black transition-all ${on
                                                    ? 'bg-orange-500 text-white ring-2 ring-orange-300 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-800'
                                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-2 border-slate-200 dark:border-slate-600 hover:border-orange-400'
                                                    }`}
                                            >
                                                {s}
                                            </button>
                                        )
                                    })}
                                </div>
                            )}
                            {sizeKind === 'ring' && (
                                <div className="flex flex-wrap gap-2 pt-1">
                                    {RING_SIZES.map((s) => {
                                        const on = sizes.includes(s)
                                        return (
                                            <button
                                                key={s}
                                                type="button"
                                                onClick={() => togglePresetSize(s)}
                                                className={`min-w-[52px] h-11 px-3 rounded-xl text-sm font-black transition-all ${on
                                                    ? 'bg-orange-500 text-white ring-2 ring-orange-300 ring-offset-2 ring-offset-slate-50 dark:ring-offset-slate-800'
                                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-2 border-slate-200 dark:border-slate-600 hover:border-orange-400'
                                                    }`}
                                            >
                                                {s}
                                            </button>
                                        )
                                    })}
                                    <p className="w-full text-[10px] text-slate-400 font-bold italic mt-1">Taille en mm (tour de doigt) — Standard FR</p>
                                </div>
                            )}
                            {sizeKind === 'none' && (
                                <p className="text-[10px] text-slate-400 font-bold italic">Aucune taille ne sera affichée aux acheteurs.</p>
                            )}
                        </div>

                        {/* Guide des tailles — vêtements & chaussures */}
                        {(sizeKind === 'clothing' || sizeKind === 'shoes') && sizes.length > 0 && (
                            <div className="p-5 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700 space-y-3">
                                <div className="flex items-center gap-2">
                                    <Ruler size={14} className="text-orange-500" />
                                    <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">
                                        Guide des tailles (optionnel)
                                    </span>
                                </div>
                                <p className="text-[11px] text-slate-400">Renseignez les mesures réelles pour chaque taille proposée (en cm).</p>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs min-w-[340px]">
                                        <thead>
                                            <tr className="text-[10px] font-black uppercase text-slate-400">
                                                <th className="text-left py-1.5 pr-3 w-14">Taille</th>
                                                {sizeKind === 'clothing' && (
                                                    <>
                                                        <th className="text-center px-1">Poitrine</th>
                                                        <th className="text-center px-1">Taille</th>
                                                        <th className="text-center px-1">Hanches</th>
                                                        <th className="text-center px-1">Longueur</th>
                                                    </>
                                                )}
                                                {sizeKind === 'shoes' && (
                                                    <th className="text-center px-1">Longueur pied (cm)</th>
                                                )}
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                                            {sizes.map(sz => (
                                                <tr key={sz}>
                                                    <td className="py-1.5 pr-3 font-black text-slate-600 dark:text-slate-300">{sz}</td>
                                                    {sizeKind === 'clothing' && (
                                                        <>
                                                            {(['chest', 'waist', 'hips', 'length'] as const).map(field => (
                                                                <td key={field} className="px-1">
                                                                    <input
                                                                        type="text"
                                                                        inputMode="decimal"
                                                                        value={sizeGuide[sz]?.[field] ?? ''}
                                                                        onChange={e => updateSizeGuide(sz, field, e.target.value)}
                                                                        placeholder="—"
                                                                        className="w-16 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-lg py-1 px-1 text-xs font-bold text-slate-700 dark:text-slate-200 focus:border-orange-400 outline-none"
                                                                    />
                                                                </td>
                                                            ))}
                                                        </>
                                                    )}
                                                    {sizeKind === 'shoes' && (
                                                        <td className="px-1">
                                                            <input
                                                                type="text"
                                                                inputMode="decimal"
                                                                value={sizeGuide[sz]?.foot ?? ''}
                                                                onChange={e => updateSizeGuide(sz, 'foot', e.target.value)}
                                                                placeholder="—"
                                                                className="w-20 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 rounded-lg py-1 px-1 text-xs font-bold text-slate-700 dark:text-slate-200 focus:border-orange-400 outline-none"
                                                            />
                                                        </td>
                                                    )}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}

                        {/* Couleurs : pastilles uniquement (noms en accessibilité seulement) */}
                        <div>
                            <HelpLabel
                                label="Couleurs"
                                help={
                                    <p>Cochez les couleurs disponibles. Ex : ce t-shirt existe en noir et en blanc → cochez Noir et Blanc. Si une seule couleur, vous pouvez laisser vide.</p>
                                }
                            />
                            <div className="flex flex-wrap gap-2">
                                {PRODUCT_VARIANT_COLORS.map((color) => {
                                    const isSelected = selectedColors.includes(color.name)
                                    return (
                                        <button
                                            key={color.name}
                                            type="button"
                                            onClick={() => toggleVariantColor(color.name)}
                                            title={color.name}
                                            aria-label={color.name}
                                            aria-pressed={isSelected}
                                            className={`shrink-0 flex justify-center p-1 rounded-full cursor-pointer transition-all ${isSelected
                                                ? 'ring-2 ring-orange-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 scale-110'
                                                : 'hover:ring-2 hover:ring-slate-300 dark:hover:ring-slate-600'
                                                }`}
                                        >
                                            <span
                                                className={`w-10 h-10 rounded-full block ${color.hex === '#FFFFFF' ? 'border-2 border-slate-300' : color.hex === '#171717' ? 'border border-slate-600' : ''
                                                    }`}
                                                style={{ backgroundColor: color.hex }}
                                            />
                                        </button>
                                    )
                                })}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-3">Sans sélection = la section couleur sera masquée pour les clients.</p>
                        </div>
                        </>
                        )}
                            </div>
                        </details>
                    )}

                    <details open={isRealEstate || undefined} className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 open:shadow-sm">
                        <summary className="flex items-center gap-3 p-4 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
                            <FileText size={18} className="text-orange-500 shrink-0" aria-hidden="true" />
                            <span className="flex-1 min-w-0">
                                <span className="block font-bold text-slate-900 dark:text-white">{isRealEstate ? 'Localisation et bien' : 'Poids et caractéristiques'}</span>
                                <span className="block text-xs text-slate-500 dark:text-slate-400">
                                    {isRealEstate ? 'Ville, quartier, surface, statut foncier' : 'Poids, matière, marque, garantie…'}
                                </span>
                            </span>
                            <ChevronDown size={18} className="text-slate-400 transition-transform group-open:rotate-180 shrink-0" aria-hidden="true" />
                        </summary>
                        <div className="px-4 pb-5 space-y-5">
                            {!isRealEstate && (
                                <div>
                                    <HelpLabel
                                        htmlFor="ap-weight"
                                        label="Poids"
                                        help={
                                            <>
                                                <p>Le poids du produit (avec son emballage si possible). Il rassure le client et aide pour la livraison.</p>
                                                <p className="mt-1.5">Ex : téléphone <strong>200 g</strong> · paire de chaussures <strong>900 g</strong> · sac de riz <strong>25 kg</strong>.</p>
                                            </>
                                        }
                                    />
                                    <div className="flex gap-2">
                                        <input
                                            id="ap-weight"
                                            type="text"
                                            inputMode="decimal"
                                            value={weight}
                                            onChange={e => setWeight(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 8))}
                                            placeholder={weightUnit === 'kg' ? 'Ex : 2,5' : 'Ex : 500'}
                                            className="flex-1 min-w-0 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-base text-slate-900 dark:text-white outline-none border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-orange-400"
                                        />
                                        <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden" role="group" aria-label="Unité de poids">
                                            {(['g', 'kg'] as const).map(u => (
                                                <button
                                                    key={u}
                                                    type="button"
                                                    onClick={() => setWeightUnit(u)}
                                                    aria-pressed={weightUnit === u}
                                                    className={`min-w-[52px] px-3 text-sm font-black cursor-pointer transition-colors ${weightUnit === u ? 'bg-orange-500 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'}`}
                                                >
                                                    {u}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {!isRealEstate && (
                                <HelpLabel
                                    label="Caractéristiques"
                                    help={
                                        <>
                                            <p>Les infos importantes, une par ligne. Elles s’affichent sous le titre de votre produit.</p>
                                            <p className="mt-1.5 font-bold">Exemples pour {selectedCategory || 'votre produit'} :</p>
                                            <ul className="mt-1 space-y-1 list-disc list-inside">
                                                {(detailAttrs.length ? detailAttrs : ['Matière — ex: 100% coton', 'Garantie — ex: 6 mois', 'Origine — ex: Congo']).map(a => <li key={a}>{a}</li>)}
                                            </ul>
                                            <p className="mt-1.5">Astuce : vous pouvez écrire « Marque : Samsung » sur une ligne.</p>
                                        </>
                                    }
                                />
                            )}
                        {isRealEstate && (
                            <div className="space-y-4 p-5 rounded-2xl border border-amber-200 dark:border-amber-800/50 bg-amber-50/40 dark:bg-amber-950/15">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                            Ville *
                                        </label>
                                        <input
                                            value={reCity}
                                            onChange={(e) => setReCity(e.target.value)}
                                            placeholder="Ex : Brazzaville"
                                            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                            Quartier *
                                        </label>
                                        <input
                                            value={reDistrict}
                                            onChange={(e) => setReDistrict(e.target.value)}
                                            placeholder="Ex : Bacongo, Poto-Poto…"
                                            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                        Rue / repère (optionnel)
                                    </label>
                                    <input
                                        value={reStreet}
                                        onChange={(e) => setReStreet(e.target.value)}
                                        placeholder="Ex : près de la pharmacie…"
                                        className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                            Surface {subcategoryNeedsSurface(selectedSubcategory) ? '*' : ''}
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={reSurfaceValue}
                                            onChange={(e) => setReSurfaceValue(e.target.value)}
                                            placeholder="Ex : 250"
                                            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                            Unité
                                        </label>
                                        <select
                                            value={reSurfaceUnit}
                                            onChange={(e) => setReSurfaceUnit(e.target.value as 'm2' | 'ares')}
                                            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm font-bold"
                                        >
                                            <option value="m2">m²</option>
                                            <option value="ares">Ares</option>
                                        </select>
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                            Pièces
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={reRooms}
                                            onChange={(e) => setReRooms(e.target.value)}
                                            placeholder="—"
                                            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                        />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                            Chambres
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            value={reBedrooms}
                                            onChange={(e) => setReBedrooms(e.target.value)}
                                            placeholder="—"
                                            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                        État du bien *
                                    </label>
                                    <select
                                        value={rePropertyCondition}
                                        onChange={(e) => setRePropertyCondition(e.target.value)}
                                        className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm font-bold"
                                    >
                                        <option value="">— Choisir —</option>
                                        {RE_PROPERTY_CONDITIONS.map((o) => (
                                            <option key={o} value={o}>
                                                {o}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                        Statut foncier / document *
                                    </label>
                                    <select
                                        value={reLandLegalStatus}
                                        onChange={(e) => setReLandLegalStatus(e.target.value)}
                                        className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm font-bold"
                                    >
                                        <option value="">— Choisir —</option>
                                        {RE_LAND_LEGAL_OPTIONS.map((o) => (
                                            <option key={o} value={o}>
                                                {o}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-2 block">
                                        Précisions juridiques (optionnel)
                                    </label>
                                    <textarea
                                        value={reLegalNotes}
                                        onChange={(e) => setReLegalNotes(e.target.value)}
                                        rows={3}
                                        placeholder="Ex : copie titre disponible sur demande…"
                                        className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm resize-none"
                                    />
                                </div>
                            </div>
                        )}

                        {isRealEstate && (
                            <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">
                                Points complémentaires (optionnel)
                            </p>
                        )}

                        <div className="space-y-3">
                            {features.map((feat, i) => (
                                <div key={i} className="flex gap-2">
                                    <input
                                        value={feat}
                                        onChange={e => updateFeature(i, e.target.value)}
                                        placeholder={
                                            detailAttrs[i]
                                            ?? `Caractéristique ${i + 1} (ex: Matière 100% coton)`
                                        }
                                        className="flex-1 p-3 rounded-xl bg-slate-50 dark:bg-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-orange-400 text-sm"
                                    />
                                    {features.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => removeFeature(i)}
                                            className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-red-500 transition-colors"
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={addFeature}
                            className="flex items-center gap-2 text-orange-500 text-xs font-black uppercase hover:underline"
                        >
                            <Plus size={14} /> Ajouter une caractéristique
                        </button>
                        </div>
                    </details>

                    {!isRealEstate && (subscriptionPlan === 'pro' || subscriptionPlan === 'premium') && (
                        <details className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 open:shadow-sm">
                            <summary className="flex items-center gap-3 p-4 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
                                <Tag size={18} className="text-orange-500 shrink-0" aria-hidden="true" />
                                <span className="flex-1 min-w-0">
                                    <span className="block font-bold text-slate-900 dark:text-white">Prix barré</span>
                                    <span className="block text-xs text-slate-500 dark:text-slate-400">Montrer l’ancien prix pour afficher la réduction</span>
                                </span>
                                <ChevronDown size={18} className="text-slate-400 transition-transform group-open:rotate-180 shrink-0" aria-hidden="true" />
                            </summary>
                            <div className="px-4 pb-5">
                        <div className="p-5 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/20 rounded-2xl border border-amber-200/60 dark:border-amber-800/40 space-y-3">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-black uppercase tracking-widest text-amber-700 dark:text-amber-400">Prix barré (optionnel)</span>
                                <span className="text-[10px] font-bold bg-amber-500 text-white px-2 py-0.5 rounded-full">
                                    {subscriptionPlan === 'premium' ? 'Premium' : 'Pro'}
                                </span>
                            </div>
                            <p className="text-[10px] text-amber-700/70 dark:text-amber-400/70 font-semibold -mt-1">
                                Affichez l'ancien prix barré pour montrer la réduction. Doit être supérieur au prix actuel.
                            </p>
                            <div className="relative">
                                <input
                                    type="number"
                                    value={comparePrice}
                                    onChange={e => setComparePrice(e.target.value)}
                                    placeholder="Ex: 8000"
                                    className="w-full p-4 pr-20 rounded-2xl bg-white dark:bg-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-amber-400 text-xl font-black line-through text-slate-400"
                                />
                                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-black text-sm">FCFA</span>
                            </div>
                            {comparePrice && price && parseInt(comparePrice) > parseInt(price) && (
                                <p className="text-[10px] text-green-600 dark:text-green-400 font-bold">
                                    Réduction affichée : -{Math.round((1 - parseInt(price) / parseInt(comparePrice)) * 100)}% sur la fiche produit
                                </p>
                            )}
                            {comparePrice && price && parseInt(comparePrice) <= parseInt(price) && (
                                <p className="text-[10px] text-red-500 font-bold">
                                    L'ancien prix doit être supérieur au prix actuel.
                                </p>
                            )}
                        </div>
                            </div>
                        </details>
                    )}
                </section>

                {/* ===== PUBLIER ===== */}
                <section className="max-w-xl space-y-4 pt-2" aria-label="Publier">
                    {!loading && (
                        <ul className="grid grid-cols-2 gap-2" aria-label="Ce qu’il faut pour publier">
                            {essentialChecklist.map(item => (
                                <li
                                    key={item.label}
                                    className={`flex items-center gap-2 text-sm font-bold rounded-xl px-3 py-2 border ${item.done
                                        ? 'bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-800/50 text-green-800 dark:text-green-300'
                                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                >
                                    <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${item.done ? 'bg-green-600 text-white' : 'border-2 border-slate-300 dark:border-slate-600'}`} aria-hidden="true">
                                        {item.done && <Check size={12} />}
                                    </span>
                                    <span>{item.label}</span>
                                    <span className="sr-only">{item.done ? ' : fait' : ' : à faire'}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {!loading && !publishReadiness.ok && publishReadiness.hints.length > 0 && (
                        <ul className="text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-4 py-3 space-y-1 list-disc list-inside">
                            {publishReadiness.hints.slice(0, 4).map((h, idx) => (
                                <li key={idx}>{h}</li>
                            ))}
                        </ul>
                    )}
                    {loading && (
                        <div className="w-full space-y-1.5" role="status">
                            <div className="flex justify-between text-xs font-black text-slate-600 dark:text-slate-400">
                                <span>{publishLabel || 'Publication…'}</span>
                                <span>{publishProgress}%</span>
                            </div>
                            <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-green-500 rounded-full transition-[width] duration-300 ease-out"
                                    style={{ width: `${Math.max(publishProgress, 3)}%` }}
                                />
                            </div>
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={loading || !publishReadiness.ok}
                        className="w-full min-h-[56px] flex items-center justify-center gap-2 px-8 py-4 rounded-2xl bg-green-600 text-white font-black text-base hover:bg-green-700 transition-colors shadow-lg shadow-green-600/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                        {loading ? <Loader2 size={18} className="animate-spin shrink-0" /> : <Check size={18} />}
                        {loading ? (publishLabel || 'Publication…') : 'Publier le produit'}
                    </button>
                </section>
            </div>
        </div>

        {/* ── Modal campagne pub post-publication ── */}
        {adModal && (
            <Suspense fallback={null}>
                <AdCampaignModal
                    productId={adModal.productId}
                    productName={adModal.productName}
                    productImages={adModal.images}
                    onClose={() => { setAdModal(null); window.location.href = '/vendor/dashboard?tab=products' }}
                    onSuccess={() => { setAdModal(null); window.location.href = '/vendor/dashboard?tab=products' }}
                />
            </Suspense>
        )}

        {/* ── Recadrage ── */}
        {cropTarget && (
            <Suspense fallback={<div className="fixed inset-0 z-[60] bg-slate-950 flex items-center justify-center text-white font-black animate-pulse">Chargement…</div>}>
                <ImageCropModal
                    source={cropTarget.file}
                    title={cropTarget.slot === 'main' ? 'Cadrer la photo principale' : 'Recadrer la photo'}
                    onCancel={() => setCropTarget(null)}
                    onDone={(cropped) => {
                        if (cropTarget.slot === 'main') {
                            setMainImage(cropped)
                        } else {
                            const n = [...gallery]
                            n[cropTarget.slot] = cropped
                            setGallery(n)
                        }
                        setCropTarget(null)
                    }}
                />
            </Suspense>
        )}

        {/* ── Studio Photo ── */}
        {studioOpen && studioFile && (
            <Suspense fallback={<div className="fixed inset-0 z-50 bg-slate-950 flex items-center justify-center text-white font-black animate-pulse">Chargement du studio…</div>}>
                <ProductPhotoStudio
                    file={studioFile}
                    onExport={(exportedFile: File, _state: StudioState) => {
                        if (studioSlot === 'main') {
                            setMainImage(exportedFile)
                        } else {
                            const n = [...gallery]
                            n[studioSlot as number] = exportedFile
                            setGallery(n)
                        }
                        setStudioOpen(false)
                        setStudioFile(null)
                    }}
                    onClose={() => { setStudioOpen(false); setStudioFile(null) }}
                />
            </Suspense>
        )}
        </>
    )
}
