'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import {
    Shield, Upload, CreditCard, CheckCircle, Clock,
    XCircle, ArrowLeft, Loader2, BookOpen, MapPin, Navigation,
    Building2, User, Bell,
} from 'lucide-react'
import { toast } from 'sonner'
import { submitVerification, remindVerificationAdmin, getVerificationUploadSession } from '@/app/actions/verifications'
import { compressDocumentPhoto } from '@/lib/compressImageForUpload'

interface Props {
    user: any
    profile: any
    existingVerification: any
    /** Date de la relance déjà envoyée à l'admin pour cette demande (une seule par demande). */
    reminderSentAt?: string | null
}

/** Délai avant de pouvoir relancer l'admin (identique au serveur). */
const REMINDER_DELAY_MS = 24 * 60 * 60 * 1000

function formatDayTime(iso: string): string {
    return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Brazzaville' })
}

const BUCKET = 'vendor-verifications'

// ── Helpers ────────────────────────────────────────────────────────────────
function extFromFile(file: File): string {
    const fromName = file.name.split('.').pop()?.toLowerCase()
    if (fromName && ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(fromName)) {
        return fromName === 'jpeg' ? 'jpg' : fromName
    }
    if (file.type === 'image/png') return 'png'
    if (file.type === 'image/webp') return 'webp'
    if (file.type === 'image/gif') return 'gif'
    return 'jpg'
}

function contentTypeForFile(file: File, ext: string): string {
    if (file.type && file.type.startsWith('image/')) return file.type
    if (ext === 'png') return 'image/png'
    if (ext === 'webp') return 'image/webp'
    if (ext === 'gif') return 'image/gif'
    return 'image/jpeg'
}

// ── Envoi direct au stockage (avec % de progression) ───────────────────────
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
/** Par photo (déjà allégée à ~500 Ko) : large pour les réseaux mobiles lents. */
const UPLOAD_TIMEOUT_MS = 90_000

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(msg)), ms)
        p.then(v => { clearTimeout(t); resolve(v) }, e => { clearTimeout(t); reject(e) })
    })
}

/** Envoi XHR (progression réelle, délai max) — évite les blocages du client Supabase sur mobile. */
function uploadToStorage(file: File, path: string, contentType: string, token: string, onProgress: (fraction: number) => void): Promise<void> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`)
        xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        xhr.setRequestHeader('apikey', SUPABASE_ANON)
        xhr.setRequestHeader('x-upsert', 'true')
        xhr.timeout = UPLOAD_TIMEOUT_MS
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) { onProgress(1); resolve(); return }
            const body = xhr.responseText || ''
            reject(new Error(/bucket not found/i.test(body)
                ? 'Bucket Storage « vendor-verifications » manquant en production. Contactez l\'administrateur.'
                : `Erreur d'envoi (${xhr.status}). Réessayez.`))
        }
        xhr.onerror = () => reject(new Error('NETWORK'))
        xhr.ontimeout = () => reject(new Error('UPLOAD_TIMEOUT'))
        // Même format que la bibliothèque Supabase (formulaire), avec le bon type d'image
        const body = new FormData()
        body.append('cacheControl', '3600')
        body.append('', file.slice(0, file.size, contentType), file.name)
        xhr.send(body)
    })
}

/** Lien sécurisé (90 jours) pour l'admin. */
async function signStorageUrl(path: string, token: string): Promise<string> {
    const res = await withTimeout(fetch(`${SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 90 }),
    }), 30_000, 'SIGN_TIMEOUT')
    const json = await res.json().catch(() => null) as { signedURL?: string } | null
    if (!res.ok || !json?.signedURL) throw new Error('SIGN_FAILED')
    return `${SUPABASE_URL}/storage/v1${encodeURI(json.signedURL)}`
}

function formatKb(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`
}

// ── Tooltip "?" ────────────────────────────────────────────────────────────
function InfoTooltip({ why, howUsed }: { why: string; howUsed: string }) {
    const [open, setOpen] = useState(false)
    const ref = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (!open) return
        function handler(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
        }
        document.addEventListener('mousedown', handler)
        return () => document.removeEventListener('mousedown', handler)
    }, [open])

    return (
        <div ref={ref} className="relative inline-flex">
            <button
                type="button"
                onClick={() => setOpen(v => !v)}
                className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/30 text-blue-500 text-[10px] font-black flex items-center justify-center hover:bg-blue-200 dark:hover:bg-blue-800/50 transition-colors"
                aria-label="En savoir plus"
            >
                ?
            </button>
            {open && (
                <div className="absolute left-0 top-7 z-50 w-72 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-100 dark:border-slate-700 p-4 text-left">
                    <div className="mb-3">
                        <p className="text-[10px] font-black uppercase text-blue-500 tracking-wider mb-1">Pourquoi on demande ça ?</p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{why}</p>
                    </div>
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-700">
                        <p className="text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1">Ce qu&apos;on en fait</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{howUsed}</p>
                    </div>
                </div>
            )}
        </div>
    )
}

// ── Label de section ───────────────────────────────────────────────────────
function SectionLabel({
    icon: Icon,
    label,
    why,
    howUsed,
    optional,
}: {
    icon: React.ElementType
    label: string
    why: string
    howUsed: string
    optional?: boolean
}) {
    return (
        <div className="flex items-center gap-2 mb-2">
            <Icon size={14} className="text-slate-400 flex-shrink-0" />
            <span className="text-xs font-black uppercase text-slate-500 dark:text-slate-400 tracking-wide">
                {label}
            </span>
            {optional && (
                <span className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded-full">
                    optionnel
                </span>
            )}
            <InfoTooltip why={why} howUsed={howUsed} />
        </div>
    )
}

// ── Options de pièce d'identité ────────────────────────────────────────────
const ID_OPTIONS = [
    { id: 'cni' as const,      label: 'CNI',       sub: 'Carte Nationale',      hasVerso: true  },
    { id: 'passport' as const, label: 'Passeport', sub: 'Pour étrangers',        hasVerso: false },
    { id: 'permis' as const,   label: 'Permis',    sub: 'Permis de conduire',   hasVerso: true  },
]

// ── Zone d'upload photo ────────────────────────────────────────────────────
function PhotoUploadZone({
    id,
    preview,
    label,
    onSelect,
}: {
    id: string
    preview: string | null
    label: string
    onSelect: (file: File) => void
}) {
    return (
        <div>
            <div
                className={`relative w-full aspect-video rounded-2xl border-2 border-dashed overflow-hidden cursor-pointer transition-colors ${
                    preview
                        ? 'border-green-300 dark:border-green-700'
                        : 'border-slate-200 dark:border-slate-700 hover:border-orange-300 dark:hover:border-orange-700'
                }`}
                onClick={() => document.getElementById(id)?.click()}
            >
                {preview ? (
                    <img src={preview} alt={label} className="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />
                ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                        <Upload size={28} className="mb-2" />
                        <p className="text-xs font-bold text-center px-4">{label}</p>
                        <p className="text-[10px]">Photo du téléphone — allégée automatiquement</p>
                    </div>
                )}
            </div>
            <input id={id} type="file" accept="image/*" className="hidden"
                onChange={(e) => e.target.files?.[0] && onSelect(e.target.files[0])} />
        </div>
    )
}

// ── Composant principal ────────────────────────────────────────────────────
export default function VendorVerificationClient({ user, profile, existingVerification, reminderSentAt }: Props) {
    const router = useRouter()
    const supabase = getSupabaseBrowserClient()
    // La dernière demande fait foi :
    // - une demande en attente → écran « en attente » (jamais un 2e envoi), même si le profil
    //   est resté « unverified » ;
    // - « en attente » sans demande enregistrée (ancien envoi interrompu) → le vendeur peut renvoyer.
    const rawStatus = profile?.verification_status || 'unverified'
    const status = rawStatus === 'verified'
        ? 'verified'
        : existingVerification?.status === 'pending'
            ? 'pending'
            : rawStatus === 'pending' ? 'unverified' : rawStatus

    // Relance de l'admin (une seule par demande, 24 h après l'envoi)
    const [reminding, setReminding] = useState(false)
    const [remindedAt, setRemindedAt] = useState<string | null>(reminderSentAt ?? null)
    const sentAtIso: string | null = existingVerification?.created_at ?? null
    const reminderAvailableAt = sentAtIso ? new Date(new Date(sentAtIso).getTime() + REMINDER_DELAY_MS) : null
    const canRemindNow = !remindedAt && !!reminderAvailableAt && Date.now() >= reminderAvailableAt.getTime()

    const handleRemind = async () => {
        if (reminding || remindedAt) return
        setReminding(true)
        try {
            const r = await remindVerificationAdmin()
            if ('error' in r) toast.error(r.error)
            else {
                setRemindedAt(new Date().toISOString())
                toast.success('Relance envoyée à l’administrateur')
            }
        } catch {
            toast.error('Relance impossible. Vérifiez votre connexion et réessayez.')
        } finally {
            setReminding(false)
        }
    }

    // ── State ──────────────────────────────────────────────────────────────
    const [vendorProfileType, setVendorProfileType] = useState<'particulier' | 'entreprise'>('particulier')
    const [rccmNumber, setRccmNumber]       = useState('')
    const [idType, setIdType]               = useState<'cni' | 'passport' | 'permis'>('cni')
    const [idPhoto, setIdPhoto]             = useState<File | null>(null)
    const [idPhotoPreview, setIdPhotoPreview] = useState<string | null>(null)
    const [idPhotoBack, setIdPhotoBack]     = useState<File | null>(null)
    const [idPhotoBackPreview, setIdPhotoBackPreview] = useState<string | null>(null)
    const [managerName, setManagerName]     = useState('')
    const [niuNumber, setNiuNumber]         = useState('')
    const [address, setAddress]             = useState('')
    const [addressLat, setAddressLat]       = useState<number | null>(null)
    const [addressLng, setAddressLng]       = useState<number | null>(null)
    const [gpsLoading, setGpsLoading]       = useState(false)
    const [gpsConfirmOpen, setGpsConfirmOpen] = useState(false)
    const [submitting, setSubmitting]       = useState(false)
    const [uploadProgress, setUploadProgress] = useState('')
    /** Envoi réussi : on affiche l'écran « C'est envoyé » (sans attendre le rechargement). */
    const [justSent, setJustSent]           = useState(false)
    /** Compression lancée dès le choix de la photo (prête au moment d'envoyer) */
    const prepRef = useRef<{ front?: Promise<File>; back?: Promise<File> }>({})
    const [prepInfo, setPrepInfo] = useState<{ front?: string; back?: string }>({})

    const currentIdOption = ID_OPTIONS.find(o => o.id === idType)!
    const isEntreprise = vendorProfileType === 'entreprise'

    // ── Handlers ───────────────────────────────────────────────────────────
    const validateAndSetPhoto = (file: File): File | null => {
        // Les photos de téléphone font souvent 5 à 12 Mo : elles sont allégées automatiquement à l'envoi
        if (file.size > 50 * 1024 * 1024) { toast.error('Photo trop lourde (50 Mo max). Reprenez-la avec l\'appareil photo, en qualité normale.'); return null }
        if (file.type && !file.type.startsWith('image/')) { toast.error('Seules les images sont acceptées'); return null }
        return file
    }

    /** Allège la photo tout de suite, en arrière-plan, pendant que le vendeur remplit le reste. */
    const preparePhoto = (side: 'front' | 'back', file: File) => {
        setPrepInfo(prev => ({ ...prev, [side]: 'Allègement de la photo…' }))
        const job = compressDocumentPhoto(file).catch(() => file)
        prepRef.current[side] = job
        void job.then(f => {
            if (prepRef.current[side] !== job) return
            setPrepInfo(prev => ({ ...prev, [side]: `Photo prête (${formatKb(f.size)})` }))
        })
    }

    const handleFrontSelect = (file: File) => {
        const valid = validateAndSetPhoto(file)
        if (!valid) return
        setIdPhoto(valid)
        setIdPhotoPreview(URL.createObjectURL(valid))
        preparePhoto('front', valid)
        void warmToken()
    }

    const handleBackSelect = (file: File) => {
        const valid = validateAndSetPhoto(file)
        if (!valid) return
        setIdPhotoBack(valid)
        setIdPhotoBackPreview(URL.createObjectURL(valid))
        preparePhoto('back', valid)
        void warmToken()
    }

    /**
     * Jeton de connexion pour l'envoi des photos.
     * - préparé À L'AVANCE (ouverture de la page, retour sur l'onglet, choix d'une photo) :
     *   sur réseau lent, le renouvellement peut prendre longtemps ;
     * - au moment d'envoyer : jeton gardé s'il est encore valable, sinon renouvellement
     *   navigateur, puis secours côté serveur (cookies) ;
     * - « logged_out » seulement si le serveur confirme que la personne n'est plus connectée.
     */
    const tokenRef = useRef<{ token: string; exp: number } | null>(null)
    const keepToken = (token?: string | null, expiresAt?: number | null) => {
        if (token) tokenRef.current = { token, exp: (expiresAt ?? Math.floor(Date.now() / 1000) + 600) * 1000 }
    }
    const tokenIsFresh = () => !!tokenRef.current && tokenRef.current.exp - Date.now() > 120_000

    const warmToken = async () => {
        if (tokenIsFresh()) return
        try {
            const { data } = await withTimeout(supabase.auth.getSession(), 45_000, 'SESSION_TIMEOUT')
            keepToken(data.session?.access_token, data.session?.expires_at)
        } catch { /* on réessaiera à l'envoi */ }
    }

    useEffect(() => {
        void warmToken()
        const onVisible = () => { if (document.visibilityState === 'visible') void warmToken() }
        document.addEventListener('visibilitychange', onVisible)
        return () => document.removeEventListener('visibilitychange', onVisible)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const getAccessToken = async (): Promise<{ token: string } | { error: 'logged_out' | 'slow' }> => {
        if (tokenIsFresh()) return { token: tokenRef.current!.token }
        try {
            const { data } = await withTimeout(supabase.auth.getSession(), 30_000, 'SESSION_TIMEOUT')
            keepToken(data.session?.access_token, data.session?.expires_at)
            if (tokenIsFresh()) return { token: tokenRef.current!.token }
        } catch { /* secours serveur ci-dessous */ }
        try {
            const r = await withTimeout(getVerificationUploadSession(), 45_000, 'SERVER_SESSION_TIMEOUT')
            if ('token' in r) { keepToken(r.token, r.expiresAt); return { token: r.token } }
            return { error: 'logged_out' }
        } catch {
            return { error: 'slow' }
        }
    }

    /**
     * Envoie une photo (déjà allégée) et renvoie son lien sécurisé.
     * Une nouvelle tentative automatique en cas de coupure réseau.
     */
    const uploadDocument = async (file: File, basePath: string, token: string, onProgress: (f: number) => void): Promise<string> => {
        if (file.size > 8 * 1024 * 1024) {
            throw new Error('Photo trop lourde même après allègement. Reprenez-la en photo normale (pas en mode « haute résolution »).')
        }
        const ext = extFromFile(file)
        const path = `${basePath}.${ext}`
        const contentType = contentTypeForFile(file, ext)
        let lastErr: unknown = null
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                onProgress(0)
                await uploadToStorage(file, path, contentType, token, onProgress)
                return await signStorageUrl(path, token)
            } catch (e) {
                lastErr = e
                const m = String((e as Error)?.message || '')
                if (!['NETWORK', 'UPLOAD_TIMEOUT', 'SIGN_TIMEOUT'].includes(m)) break
            }
        }
        const m = String((lastErr as Error)?.message || '')
        if (m === 'UPLOAD_TIMEOUT' || m === 'SIGN_TIMEOUT') throw new Error('Délai dépassé : le réseau est très lent. Réessayez, si possible en Wi-Fi.')
        if (m === 'NETWORK') throw new Error('Connexion perdue pendant l’envoi. Vérifiez votre réseau et réessayez.')
        if (m === 'SIGN_FAILED') throw new Error('Impossible de sécuriser la photo. Réessayez.')
        throw lastErr instanceof Error ? lastErr : new Error('Erreur d’envoi. Réessayez.')
    }

    const captureGps = () => {
        setGpsConfirmOpen(false)
        setGpsLoading(true)
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const lat = pos.coords.latitude
                const lng = pos.coords.longitude
                setAddressLat(lat)
                setAddressLng(lng)
                if (!address.trim()) {
                    setAddress(`${lat.toFixed(6)}, ${lng.toFixed(6)}`)
                }
                setGpsLoading(false)
                toast.success('Position GPS enregistrée')
            },
            () => {
                toast.error("Impossible d'accéder à la position GPS")
                setGpsLoading(false)
            },
            { enableHighAccuracy: true, timeout: 10000 }
        )
    }

    const handleSubmit = async () => {
        if (!idPhoto) { toast.error("La photo recto de la pièce d'identité est obligatoire"); return }
        if (currentIdOption.hasVerso && !idPhotoBack) { toast.error(`Le verso de votre ${currentIdOption.label} est obligatoire`); return }
        if (!managerName.trim()) { toast.error('Le nom complet est obligatoire'); return }
        if (!address.trim()) { toast.error("L'adresse est obligatoire"); return }
        if (isEntreprise && !rccmNumber.trim()) { toast.error('Le RCCM est obligatoire pour une entreprise'); return }
        if (isEntreprise && !niuNumber.trim()) { toast.error('Le NIU est obligatoire pour une entreprise'); return }

        setSubmitting(true)
        setUploadProgress('Préparation des photos…')
        try {
            const auth = await getAccessToken()
            if ('error' in auth) {
                if (auth.error === 'logged_out') {
                    toast.error('Vous avez été déconnecté. Reconnectez-vous, puis renvoyez vos documents.', {
                        duration: 15_000,
                        action: { label: 'Me reconnecter', onClick: () => { window.location.href = '/login?next=' + encodeURIComponent('/vendor/verification') } },
                    })
                } else {
                    toast.error('Connexion internet trop lente. Vos informations sont gardées : patientez un instant puis touchez à nouveau « Soumettre ».', { duration: 12_000 })
                }
                return
            }
            const token = auth.token

            // Photos allégées (souvent déjà prêtes : la compression a démarré au choix de la photo)
            const frontFile = await (prepRef.current.front ?? compressDocumentPhoto(idPhoto).catch(() => idPhoto))
            const backFile = idPhotoBack
                ? await (prepRef.current.back ?? compressDocumentPhoto(idPhotoBack).catch(() => idPhotoBack))
                : null

            // Recto et verso envoyés EN MÊME TEMPS, avec un pourcentage global
            const timestamp = Date.now()
            const total = frontFile.size + (backFile?.size ?? 0)
            const done = { front: 0, back: 0 }
            const report = () => {
                const pct = Math.min(99, Math.round(((done.front * frontFile.size) + (done.back * (backFile?.size ?? 0))) / Math.max(total, 1) * 100))
                setUploadProgress(`Envoi des photos… ${pct} %`)
            }
            report()

            let idPhotoUrl: string
            let idPhotoBackUrl: string | undefined
            try {
                const [frontUrl, backUrl] = await Promise.all([
                    uploadDocument(frontFile, `verifications/${user.id}/${timestamp}-id-front`, token, f => { done.front = f; report() }),
                    backFile
                        ? uploadDocument(backFile, `verifications/${user.id}/${timestamp}-id-back`, token, f => { done.back = f; report() })
                        : Promise.resolve(undefined),
                ])
                idPhotoUrl = frontUrl
                idPhotoBackUrl = backUrl
            } catch (e) {
                toast.error(String((e as Error)?.message || 'Erreur d’envoi. Réessayez.'))
                return
            }

            setUploadProgress('Envoi de la demande…')

            const result = await submitVerification({
                vendorProfileType,
                rccmNumber: rccmNumber.trim() || undefined,
                idType,
                idPhotoUrl,
                idPhotoBackUrl,
                managerName: managerName.trim(),
                niuNumber: niuNumber.trim() || undefined,
                address: address.trim(),
                addressLat: addressLat ?? undefined,
                addressLng: addressLng ?? undefined,
            })

            if (result.error) { toast.error(result.error) }
            else {
                setJustSent(true)
                window.scrollTo({ top: 0, behavior: 'smooth' })
                toast.success('Documents envoyés !')
                router.refresh()
            }
        } catch {
            toast.error('Une erreur est survenue. Vérifiez votre connexion et réessayez.')
        } finally {
            setSubmitting(false)
            setUploadProgress('')
        }
    }

    const isSubmitDisabled =
        submitting ||
        !idPhoto ||
        (currentIdOption.hasVerso && !idPhotoBack) ||
        !managerName.trim() ||
        !address.trim() ||
        (isEntreprise && !rccmNumber.trim()) ||
        (isEntreprise && !niuNumber.trim())

    // ── Écran : envoi réussi (juste après « Envoyer ») ─────────────────────
    if (justSent && status !== 'verified') {
        return (
            <div className="max-w-lg mx-auto px-4 py-16 text-center">
                <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-green-100 dark:bg-green-900/20 flex items-center justify-center">
                    <CheckCircle size={40} className="text-green-500" />
                </div>
                <h1 className="text-2xl font-black uppercase italic tracking-tighter dark:text-white mb-3">C&apos;est envoyé !</h1>
                <p className="text-base text-slate-600 dark:text-slate-300 mb-2 leading-relaxed">
                    Merci, nous avons bien reçu vos documents.
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                    Un administrateur va les examiner et reviendra vers vous sous <b>24 à 48 heures</b>, par e-mail et par notification. Vous n&apos;avez rien d&apos;autre à faire.
                </p>
                <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-4 text-left mb-8 text-sm text-slate-600 dark:text-slate-300 space-y-1.5">
                    <p className="font-bold text-slate-700 dark:text-white mb-1">En attendant, vous pouvez :</p>
                    <p>• configurer votre boutique (logo, description, téléphone) ;</p>
                    <p>• préparer les photos de vos produits.</p>
                </div>
                <Link href="/vendor/dashboard" className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-green-500 text-white font-bold text-sm hover:bg-green-600 transition-colors no-underline">
                    <ArrowLeft size={16} /> Retour à mon espace vendeur
                </Link>
            </div>
        )
    }

    // ── Écran : déjà vérifié ───────────────────────────────────────────────
    if (status === 'verified') {
        return (
            <div className="max-w-lg mx-auto px-4 py-16 text-center">
                <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-green-100 dark:bg-green-900/20 flex items-center justify-center">
                    <CheckCircle size={40} className="text-green-500" />
                </div>
                <h1 className="text-2xl font-black uppercase italic tracking-tighter dark:text-white mb-2">Compte vérifié</h1>
                <p className="text-sm text-slate-400 mb-6">Votre identité a été vérifiée. Vous pouvez publier vos produits librement.</p>
                <Link href="/vendor/dashboard" className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-green-500 text-white font-bold text-sm hover:bg-green-600 transition-colors no-underline">
                    <ArrowLeft size={16} /> Retour au dashboard
                </Link>
            </div>
        )
    }

    // ── Écran : en attente ─────────────────────────────────────────────────
    if (status === 'pending') {
        return (
            <div className="max-w-lg mx-auto px-4 py-16 text-center">
                <div className="w-20 h-20 mx-auto mb-6 rounded-full bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center">
                    <Clock size={40} className="text-blue-500" />
                </div>
                <h1 className="text-2xl font-black uppercase italic tracking-tighter dark:text-white mb-2">Documents bien reçus</h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-2">Un administrateur examine votre dossier. Cela prend généralement 24 à 48 heures.</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">Il reviendra vers vous par e-mail et par notification. Vous n&apos;avez rien d&apos;autre à faire : inutile de renvoyer vos documents.</p>

                {/* Relance de l'admin : une seule fois, 24 h après l'envoi */}
                <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/30 rounded-2xl p-4 text-left mb-6">
                    {sentAtIso && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mb-2">
                            Documents envoyés le <b>{formatDayTime(sentAtIso)}</b>.
                        </p>
                    )}
                    {remindedAt ? (
                        <p className="text-xs font-bold text-green-700 dark:text-green-400 flex items-center gap-1.5">
                            <CheckCircle size={14} /> Vous avez relancé l&apos;administrateur le {formatDayTime(remindedAt)}. Il va traiter votre demande.
                        </p>
                    ) : canRemindNow ? (
                        <>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mb-3">Toujours pas de réponse ? Vous pouvez relancer l&apos;administrateur (une seule fois).</p>
                            <button
                                type="button"
                                onClick={handleRemind}
                                disabled={reminding}
                                className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white font-bold text-sm transition-colors cursor-pointer"
                            >
                                {reminding ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />}
                                {reminding ? 'Envoi…' : 'Relancer l’administrateur'}
                            </button>
                        </>
                    ) : reminderAvailableAt ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Sans réponse, vous pourrez relancer l&apos;administrateur à partir du <b>{formatDayTime(reminderAvailableAt.toISOString())}</b> (une seule fois).
                        </p>
                    ) : null}
                </div>

                {existingVerification && (
                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-5 text-left mb-6">
                        <h3 className="text-xs font-bold uppercase text-slate-400 mb-3">Votre soumission</h3>

                        {existingVerification.id_photo_url && (
                            <div className="mb-3">
                                <p className="text-[10px] font-bold text-slate-400 mb-1">
                                    Pièce d&apos;identité recto ({existingVerification.id_type?.toUpperCase()})
                                </p>
                                <div className="relative w-full aspect-video rounded-xl overflow-hidden">
                                    <img
                                        src={existingVerification.id_photo_url}
                                        alt="Pièce d'identité"
                                        className="absolute inset-0 h-full w-full object-cover"
                                        loading="lazy"
                                        decoding="async"
                                    />
                                </div>
                            </div>
                        )}

                        {existingVerification.cni_photo_url && (
                            <div className="mb-3">
                                <p className="text-[10px] font-bold text-slate-400 mb-1">
                                    Pièce d&apos;identité verso
                                </p>
                                <div className="relative w-full aspect-video rounded-xl overflow-hidden">
                                    <img
                                        src={existingVerification.cni_photo_url}
                                        alt="Verso pièce d'identité"
                                        className="absolute inset-0 h-full w-full object-cover"
                                        loading="lazy"
                                        decoding="async"
                                    />
                                </div>
                            </div>
                        )}

                        <div className="space-y-1 text-xs">
                            {existingVerification.rccm_number && (
                                <p><span className="text-slate-400">RCCM :</span> <span className="font-bold dark:text-white font-mono">{existingVerification.rccm_number}</span></p>
                            )}
                            {existingVerification.manager_name && (
                                <p><span className="text-slate-400">Identité :</span> <span className="font-bold dark:text-white">{existingVerification.manager_name}</span></p>
                            )}
                            {existingVerification.niu_number && (
                                <p><span className="text-slate-400">NIU :</span> <span className="font-bold dark:text-white font-mono">{existingVerification.niu_number}</span></p>
                            )}
                            {existingVerification.address && (
                                <p><span className="text-slate-400">Adresse :</span> <span className="font-bold dark:text-white">{existingVerification.address}</span></p>
                            )}
                            {existingVerification.address_lat && existingVerification.address_lng && (
                                <p className="flex items-center gap-1">
                                    <span className="text-slate-400">GPS :</span>
                                    <span className="text-green-500 font-bold font-mono text-[10px]">
                                        {Number(existingVerification.address_lat).toFixed(5)}, {Number(existingVerification.address_lng).toFixed(5)}
                                    </span>
                                </p>
                            )}
                        </div>
                    </div>
                )}

                <Link href="/vendor/dashboard" className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-white font-bold text-sm hover:bg-slate-300 transition-colors no-underline">
                    <ArrowLeft size={16} /> Retour au dashboard
                </Link>
            </div>
        )
    }

    // ── Formulaire (unverified ou rejected) ────────────────────────────────
    return (
        <div className="max-w-lg mx-auto px-4 py-8">
            <Link href="/vendor/dashboard" className="inline-flex items-center gap-1 text-xs font-bold text-slate-400 hover:text-slate-600 mb-6 no-underline">
                <ArrowLeft size={14} /> Retour au dashboard
            </Link>

            <div className="text-center mb-8">
                <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center">
                    <Shield size={28} className="text-white" />
                </div>
                <h1 className="text-2xl font-black uppercase italic tracking-tighter dark:text-white mb-1">Vérification vendeur</h1>
                <p className="text-xs text-slate-400">Vérifiez votre identité pour pouvoir publier vos produits</p>
            </div>

            {/* Message de rejet */}
            {status === 'rejected' && (
                <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/30 mb-6">
                    <div className="flex items-center gap-2 mb-1">
                        <XCircle size={16} className="text-red-500" />
                        <p className="text-xs font-bold text-red-600 dark:text-red-400">Demande précédente refusée</p>
                    </div>
                    {existingVerification?.rejection_reason && (
                        <p className="text-xs text-red-500">Motif : {existingVerification.rejection_reason}</p>
                    )}
                    <p className="text-xs text-red-500 mt-1">Corrigez ce point puis renvoyez vos documents ci-dessous : un administrateur les examinera à nouveau.</p>
                </div>
            )}

            <div className="space-y-6">

                {/* ══════════════════════════════════════════════════
                    0. TYPE DE PROFIL : Particulier ou Entreprise
                ══════════════════════════════════════════════════ */}
                <div>
                    <p className="text-xs font-black uppercase text-slate-500 dark:text-slate-400 tracking-wide mb-3">
                        Je suis un(e)
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                        <button
                            type="button"
                            onClick={() => setVendorProfileType('particulier')}
                            className={`flex flex-col items-center gap-2 py-4 px-3 rounded-2xl border-2 transition-all ${
                                vendorProfileType === 'particulier'
                                    ? 'border-orange-400 bg-orange-50 dark:bg-orange-900/10'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                            }`}
                        >
                            <User size={22} className={vendorProfileType === 'particulier' ? 'text-orange-500' : 'text-slate-400'} />
                            <div>
                                <p className={`text-sm font-black ${vendorProfileType === 'particulier' ? 'text-orange-600 dark:text-orange-400' : 'text-slate-600 dark:text-slate-300'}`}>
                                    Particulier
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5 text-center leading-tight">
                                    Revendeur, artisan, indépendant
                                </p>
                            </div>
                        </button>
                        <button
                            type="button"
                            onClick={() => setVendorProfileType('entreprise')}
                            className={`flex flex-col items-center gap-2 py-4 px-3 rounded-2xl border-2 transition-all ${
                                vendorProfileType === 'entreprise'
                                    ? 'border-orange-400 bg-orange-50 dark:bg-orange-900/10'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                            }`}
                        >
                            <Building2 size={22} className={vendorProfileType === 'entreprise' ? 'text-orange-500' : 'text-slate-400'} />
                            <div>
                                <p className={`text-sm font-black ${vendorProfileType === 'entreprise' ? 'text-orange-600 dark:text-orange-400' : 'text-slate-600 dark:text-slate-300'}`}>
                                    Entreprise
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5 text-center leading-tight">
                                    ETS, SARL, SA, association
                                </p>
                            </div>
                        </button>
                    </div>
                    {vendorProfileType === 'particulier' && (
                        <p className="mt-2 text-[10px] text-slate-400 leading-relaxed bg-slate-50 dark:bg-slate-800/50 rounded-xl px-3 py-2">
                            Les particuliers n&apos;ont pas besoin de RCCM ni de NIU pour s&apos;inscrire. Pour certaines activités réglementées (import-export, alimentaire…), une immatriculation peut être requise ultérieurement.
                        </p>
                    )}
                </div>

                {/* ══════════════════════════════════════════════════
                    1. RCCM (entreprises uniquement)
                ══════════════════════════════════════════════════ */}
                {isEntreprise && (
                    <div>
                        <SectionLabel
                            icon={BookOpen}
                            label="RCCM"
                            why="Le RCCM (Registre du Commerce et du Crédit Mobilier) atteste que votre activité est officiellement enregistrée au Congo. C'est le document clé pour les commerçants formels."
                            howUsed="Ce numéro est vérifié par notre équipe pour confirmer que votre établissement est légalement constitué. Il n'est jamais affiché publiquement."
                        />
                        <input
                            type="text"
                            value={rccmNumber}
                            onChange={(e) => setRccmNumber(e.target.value.toUpperCase())}
                            placeholder="Ex : BRAZ-2024-B12-00123"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30 font-mono tracking-wide"
                        />
                        <p className="text-[10px] text-slate-400 mt-1.5">
                            Registre du Commerce et du Crédit Mobilier (Congo)
                        </p>
                    </div>
                )}

                {/* ══════════════════════════════════════════════════
                    2. PIÈCE D'IDENTITÉ
                ══════════════════════════════════════════════════ */}
                <div>
                    <SectionLabel
                        icon={CreditCard}
                        label="Pièce d'identité"
                        why="Nous vérifions que la personne qui gère ce compte est réelle et identifiable. Cela protège les acheteurs et garantit la fiabilité de la plateforme."
                        howUsed="Vos documents sont stockés de façon chiffrée dans notre espace sécurisé. Ils ne sont jamais partagés avec des tiers ni utilisés à d'autres fins que la vérification."
                    />

                    {/* Toggle CNI / Passeport / Permis */}
                    <div className="flex gap-2 mb-3">
                        {ID_OPTIONS.map(opt => (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => { setIdType(opt.id); setIdPhotoBack(null); setIdPhotoBackPreview(null); prepRef.current.back = undefined; setPrepInfo(prev => ({ ...prev, back: undefined })) }}
                                className={`flex-1 py-2.5 px-2 rounded-xl border-2 transition-all text-left ${
                                    idType === opt.id
                                        ? 'border-orange-400 bg-orange-50 dark:bg-orange-900/10'
                                        : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                                }`}
                            >
                                <p className={`text-xs font-black ${idType === opt.id ? 'text-orange-600 dark:text-orange-400' : 'text-slate-600 dark:text-slate-300'}`}>
                                    {opt.label}
                                </p>
                                <p className="text-[10px] text-slate-400 mt-0.5 leading-tight">{opt.sub}</p>
                            </button>
                        ))}
                    </div>

                    {/* Recto */}
                    <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                        {currentIdOption.hasVerso ? 'Recto' : 'Photo principale'}
                    </p>
                    <PhotoUploadZone
                        id="id-photo-front"
                        preview={idPhotoPreview}
                        label={
                            idType === 'cni'      ? 'Face avant de votre CNI'
                            : idType === 'passport' ? 'Page principale du passeport'
                            :                        'Face avant de votre permis'
                        }
                        onSelect={handleFrontSelect}
                    />
                    {prepInfo.front && (
                        <p className="mt-1.5 text-[11px] font-bold text-green-700 dark:text-green-400">{prepInfo.front}</p>
                    )}

                    {/* Verso (CNI et permis seulement) */}
                    {currentIdOption.hasVerso && (
                        <div className="mt-4">
                            <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                                Verso <span className="text-orange-500 ml-1">obligatoire</span>
                            </p>
                            <PhotoUploadZone
                                id="id-photo-back"
                                preview={idPhotoBackPreview}
                                label={
                                    idType === 'cni'
                                        ? 'Face arrière de votre CNI'
                                        : 'Face arrière de votre permis'
                                }
                                onSelect={handleBackSelect}
                            />
                            {prepInfo.back && (
                                <p className="mt-1.5 text-[11px] font-bold text-green-700 dark:text-green-400">{prepInfo.back}</p>
                            )}
                        </div>
                    )}

                    {/* Nom */}
                    <div className="mt-4">
                        <label className="text-[10px] font-bold uppercase text-slate-400 mb-1.5 block">
                            {isEntreprise ? 'Nom complet du représentant légal' : 'Votre nom complet'} <span className="text-slate-300">(tel qu&apos;il figure sur la pièce)</span>
                        </label>
                        <input
                            type="text"
                            value={managerName}
                            onChange={(e) => setManagerName(e.target.value)}
                            placeholder="Ex : MBOUNGOU Jean-Pierre"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30"
                        />
                    </div>
                </div>

                {/* ══════════════════════════════════════════════════
                    3. NIU (entreprises uniquement)
                ══════════════════════════════════════════════════ */}
                {isEntreprise && (
                    <div>
                        <SectionLabel
                            icon={BookOpen}
                            label="NIU"
                            why="Le NIU (Numéro d'Identification Unique) est votre identifiant fiscal auprès des autorités congolaises. Il prouve que votre activité est déclarée."
                            howUsed="Ce numéro est vérifié par notre équipe pour valider la légalité de votre établissement. Il vous permet d'obtenir le badge « Entreprise vérifiée » sur votre profil."
                        />
                        <input
                            type="text"
                            value={niuNumber}
                            onChange={(e) => setNiuNumber(e.target.value.toUpperCase())}
                            placeholder="Ex : M2024-XXXXX"
                            className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30 font-mono"
                        />
                        <p className="text-[10px] text-slate-400 mt-1.5">
                            Numéro d&apos;Identification Unique (fiscal)
                        </p>
                    </div>
                )}

                {/* ══════════════════════════════════════════════════
                    4. ADRESSE
                ══════════════════════════════════════════════════ */}
                <div>
                    <SectionLabel
                        icon={MapPin}
                        label={isEntreprise ? "Adresse de l'établissement" : "Votre adresse"}
                        why={isEntreprise
                            ? "L'adresse de votre boutique permet à nos équipes de vérifier l'existence physique de votre établissement et aux acheteurs de vous localiser."
                            : "Votre adresse permet à nos équipes de vous localiser et d'assurer la livraison dans votre zone."}
                        howUsed="L'adresse est visible sur votre profil public. Les coordonnées GPS (si fournies) sont utilisées uniquement pour la vérification interne."
                    />

                    <textarea
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Ex : Avenue de la Paix, Moungali, Brazzaville"
                        rows={2}
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500/30 resize-none"
                    />

                    {!gpsConfirmOpen && (
                        <button
                            type="button"
                            onClick={() => setGpsConfirmOpen(true)}
                            disabled={gpsLoading}
                            className="mt-2 flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 text-xs font-bold hover:border-orange-400 hover:text-orange-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed w-full justify-center"
                        >
                            {gpsLoading ? (
                                <>
                                    <Loader2 size={14} className="animate-spin" />
                                    Localisation en cours...
                                </>
                            ) : (
                                <>
                                    <Navigation size={14} />
                                    Utiliser ma position actuelle
                                </>
                            )}
                        </button>
                    )}

                    {gpsConfirmOpen && (
                        <div className="mt-2 p-4 rounded-2xl bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800/30">
                            <p className="text-xs font-bold text-blue-700 dark:text-blue-300 mb-1">
                                Accès à votre position GPS
                            </p>
                            <p className="text-[11px] text-blue-600 dark:text-blue-400 mb-3 leading-relaxed">
                                Mayombe Market va utiliser votre position GPS pour enregistrer les coordonnées de votre établissement. Continuer ?
                            </p>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={captureGps}
                                    className="flex-1 py-2 rounded-xl bg-blue-500 hover:bg-blue-600 text-white text-xs font-black transition-colors"
                                >
                                    Oui, utiliser ma position
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setGpsConfirmOpen(false)}
                                    className="flex-1 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-black hover:bg-slate-300 transition-colors"
                                >
                                    Annuler
                                </button>
                            </div>
                        </div>
                    )}

                    {addressLat !== null && addressLng !== null && (
                        <div className="mt-2 space-y-1.5">
                            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800/30">
                                <MapPin size={13} className="text-green-500 flex-shrink-0" />
                                <p className="text-[11px] font-bold text-green-600 dark:text-green-400 flex-1">
                                    Position capturée — {addressLat.toFixed(5)}, {addressLng.toFixed(5)}
                                </p>
                                <a
                                    href={`https://www.google.com/maps?q=${addressLat},${addressLng}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[9px] font-black uppercase text-blue-500 hover:text-blue-700 underline whitespace-nowrap"
                                >
                                    Vérifier sur Maps
                                </a>
                            </div>
                            <button
                                type="button"
                                onClick={() => { setAddressLat(null); setAddressLng(null) }}
                                className="text-[9px] font-bold text-slate-400 hover:text-red-500 transition-colors w-full text-center"
                            >
                                ✕ Effacer la position GPS
                            </button>
                        </div>
                    )}
                </div>

                {/* ══════════════════════════════════════════════════
                    BOUTON SOUMETTRE
                ══════════════════════════════════════════════════ */}
                <button
                    onClick={handleSubmit}
                    disabled={isSubmitDisabled}
                    className="w-full py-4 rounded-2xl text-sm font-black uppercase text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: 'linear-gradient(135deg, #E8A838, #D4341C)' }}
                >
                    {submitting ? (
                        <span className="flex items-center justify-center gap-2">
                            <Loader2 size={16} className="animate-spin" />
                            {uploadProgress || 'Envoi en cours…'}
                        </span>
                    ) : (
                        'Soumettre ma vérification'
                    )}
                </button>
                {submitting && (
                    <p className="text-[9px] text-slate-400 text-center mt-1">
                        Ne fermez pas cette page. Les deux photos partent en même temps.
                    </p>
                )}

                <p className="text-[10px] text-slate-400 text-center">
                    Vos informations sont confidentielles et uniquement utilisées pour vérifier votre identité.
                </p>
            </div>
        </div>
    )
}
