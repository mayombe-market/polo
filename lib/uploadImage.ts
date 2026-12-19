import { compressImageForUpload, downscaleWithCanvas } from '@/lib/compressImageForUpload'

type Signature = { cloudName: string; apiKey: string; timestamp: number; signature: string; folder: string; publicId?: string }

/** Aucun octet envoyé pendant ce délai → connexion considérée bloquée (pas de durée max tant que ça avance). */
export const UPLOAD_STALL_TIMEOUT_MS = 30_000
/** Un téléphone d'entrée de gamme peut mettre 20 à 40 s pour alléger une photo de 12 Mo. */
const COMPRESS_TIMEOUT_MS = 60_000
const COMPRESS_TIMEOUT_BIG_MS = 180_000
/** Limite du service photo (Cloudinary) : au-delà, l'envoi serait refusé après un long transfert. */
const MAX_SEND_BYTES = 10 * 1024 * 1024
const SIGNATURE_REUSE_MS = 30 * 60_000
/** Réseau faible : chaque photo est retentée jusqu'à 4 fois, avec une pause qui s'allonge. */
const MAX_ATTEMPTS = 4
const RETRY_DELAYS_MS = [2_000, 5_000, 10_000]
/** Réseau coupé (mode avion, plus de data) : on attend son retour jusqu'à 60 s avant de réessayer. */
const WAIT_ONLINE_MAX_MS = 60_000
/** Passage par le site : limite d'une requête Vercel (~4,5 Mo). */
const SITE_MAX_BYTES = 4 * 1024 * 1024
/** Dès qu'une photo n'est passée QUE par le site, les suivantes y vont directement. */
let preferSite = false

export class UploadError extends Error {
    constructor(message: string, readonly retryable: boolean) {
        super(message)
    }
}

let cachedSignature: { at: number; value: Promise<Signature> } | null = null

async function fetchSignature(publicId?: string): Promise<Signature> {
    let res: Response
    try {
        res = await fetch('/api/upload/sign', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(publicId ? { publicId } : {}),
        })
    } catch {
        // Coupure réseau avant même l'envoi : on pourra réessayer
        throw new UploadError('Connexion perdue pendant la préparation de l’envoi.', true)
    }
    const body = await res.json().catch(() => ({}))
    if (res.status === 401) throw new UploadError('Session expirée : reconnectez-vous puis réessayez.', false)
    if (!res.ok) throw new UploadError(body.error || `Envoi d’images indisponible (${res.status}).`, false)
    return body as Signature
}

function getSignature(publicId?: string | null): Promise<Signature> {
    // Signature propre à la photo (nom fixe = pas de doublon) ; sinon signature partagée
    if (publicId) return fetchSignature(publicId)
    if (!cachedSignature || Date.now() - cachedSignature.at > SIGNATURE_REUSE_MS) {
        const value = fetchSignature()
        cachedSignature = { at: Date.now(), value }
        value.catch(() => { cachedSignature = null })
    }
    return cachedSignature.value
}

async function compress(file: File): Promise<File> {
    // Une grosse photo ne peut pas partir telle quelle (limite 10 Mo / 25 Mpx du service photo) :
    // on lui laisse plus de temps pour être allégée.
    const big = file.size > 1.5 * 1024 * 1024
    let timer: ReturnType<typeof setTimeout> | undefined
    let out = file
    try {
        out = await Promise.race([
            compressImageForUpload(file),
            new Promise<File>(resolve => { timer = setTimeout(() => resolve(file), big ? COMPRESS_TIMEOUT_BIG_MS : COMPRESS_TIMEOUT_MS) }),
        ])
    } catch {
        out = file
    } finally {
        clearTimeout(timer)
    }
    // Rien n'a été allégé sur une grosse photo (48 Mpx, HEIC, téléphone lent…) → méthode de secours
    if (big && (out === file || out.size >= file.size)) {
        const fallback = await downscaleWithCanvas(file, 1280, 0.72)
        if (fallback && fallback.size < out.size) out = fallback
    }
    return out
}

/**
 * Mémoire de l'envoi, par photo choisie (même objet File) :
 * si le vendeur appuie de nouveau sur « Publier », les photos déjà arrivées ne repartent pas,
 * et celles déjà allégées ne sont pas recompressées (long sur un petit téléphone).
 */
const sentUrls = new WeakMap<File, string>()
const compressed = new WeakMap<File, Promise<File>>()

function compressOnce(file: File): Promise<File> {
    let p = compressed.get(file)
    if (!p) {
        p = compress(file)
        compressed.set(file, p)
        p.catch(() => compressed.delete(file))
    }
    return p
}

function sleep(ms: number) {
    return new Promise<void>(resolve => setTimeout(resolve, ms))
}

function isOffline(): boolean {
    return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Attend le retour du réseau (ou au plus `maxMs`). */
function waitForOnline(maxMs: number): Promise<void> {
    if (!isOffline() || typeof window === 'undefined') return Promise.resolve()
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timer)
            window.removeEventListener('online', done)
            resolve()
        }
        const timer = setTimeout(done, maxMs)
        window.addEventListener('online', done)
    })
}

/** Connexion lente annoncée par le téléphone (2G/3G, économiseur de données). */
function isSlowConnection(): boolean {
    if (typeof navigator === 'undefined') return false
    const c = (navigator as Navigator & { connection?: { effectiveType?: string; saveData?: boolean } }).connection
    if (!c) return false
    return c.saveData === true || ['slow-2g', '2g', '3g'].includes(c.effectiveType || '')
}

export type UploadNotice = (message: string | null) => void

/** Empreinte du contenu (32 caractères) : la même photo garde le même nom chez le service photo. */
async function contentId(file: File): Promise<string | null> {
    try {
        const subtle = globalThis.crypto?.subtle
        if (!subtle) return null
        const digest = await subtle.digest('SHA-256', await file.arrayBuffer())
        return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
    } catch {
        return null
    }
}

/** Photo déjà arrivée lors d'un envoi précédent dont la réponse s'est perdue ? */
async function alreadyUploaded(id: string): Promise<string | null> {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = setTimeout(() => ctrl?.abort(), 10_000)
    try {
        const res = await fetch(`/api/upload/photo?id=${id}`, { credentials: 'same-origin', signal: ctrl?.signal })
        const body = await res.json().catch(() => ({})) as { url?: unknown }
        return res.ok && typeof body.url === 'string' && body.url.startsWith('https://') ? body.url : null
    } catch {
        return null
    } finally {
        clearTimeout(timer)
    }
}

/** Envoi XHR (progression réelle + arrêt si plus aucun octet ne part pendant 30 s). */
function sendForm(target: string, form: FormData, onProgress?: (fraction: number) => void): Promise<string> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        let stallTimer: ReturnType<typeof setTimeout>
        const armStall = () => {
            clearTimeout(stallTimer)
            stallTimer = setTimeout(() => {
                xhr.abort()
                reject(new UploadError('Connexion trop lente : l’envoi de la photo est bloqué.', true))
            }, UPLOAD_STALL_TIMEOUT_MS)
        }

        xhr.open('POST', target)
        xhr.upload.onprogress = e => {
            armStall()
            if (e.lengthComputable && e.total > 0) onProgress?.(Math.min(0.99, e.loaded / e.total))
        }
        xhr.onload = () => {
            clearTimeout(stallTimer)
            let body: { secure_url?: string; error?: string | { message?: string } } = {}
            try { body = JSON.parse(xhr.responseText) } catch {}
            const msg = typeof body.error === 'string' ? body.error : body.error?.message || ''
            if (xhr.status >= 200 && xhr.status < 300 && body.secure_url) {
                onProgress?.(1)
                resolve(body.secure_url)
            } else if (xhr.status === 401) {
                reject(new UploadError('Session expirée : reconnectez-vous puis réessayez.', false))
            } else if (xhr.status >= 500 || xhr.status === 0 || xhr.status === 408) {
                reject(new UploadError('Le service photo est momentanément indisponible.', true))
            } else {
                reject(new UploadError(
                    /file size|too large|trop lourde/i.test(msg)
                        ? 'Photo trop lourde. Choisissez une photo plus légère.'
                        : /format|invalid image|non reconnu/i.test(msg)
                            ? 'Format de photo non reconnu. Utilisez une photo JPEG ou PNG.'
                            : `Envoi de la photo refusé${msg ? ` : ${msg}` : ''}.`,
                    false,
                ))
            }
        }
        xhr.onerror = () => {
            clearTimeout(stallTimer)
            reject(new UploadError('Connexion perdue pendant l’envoi de la photo.', true))
        }
        armStall()
        xhr.send(form)
    })
}

/** Envoi direct téléphone → service photo (Cloudinary). */
function sendDirect(file: File, sig: Signature, onProgress?: (fraction: number) => void): Promise<string> {
    const form = new FormData()
    form.append('file', file)
    form.append('api_key', sig.apiKey)
    form.append('timestamp', String(sig.timestamp))
    form.append('signature', sig.signature)
    form.append('folder', sig.folder)
    if (sig.publicId) {
        form.append('public_id', sig.publicId)
        form.append('overwrite', 'false')
    }
    return sendForm(`https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/image/upload`, form, onProgress)
}

/** Envoi par le site (secours : même adresse que les pages, qui elles passent). */
function sendViaSite(file: File, onProgress?: (fraction: number) => void): Promise<string> {
    const form = new FormData()
    form.append('file', file)
    return sendForm('/api/upload/photo', form, onProgress)
}

/**
 * Compresse puis envoie une photo directement du navigateur à Cloudinary (envoi binaire, sans passer par le serveur).
 * `onProgress` reçoit une fraction 0 → 1.
 */
export async function uploadImage(
    file: File,
    onProgress?: (fraction: number) => void,
    onNotice?: UploadNotice,
): Promise<string> {
    const already = sentUrls.get(file)
    if (already) {
        onProgress?.(1)
        return already
    }
    if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) {
        throw new UploadError('Ce fichier n’est pas une image.', false)
    }
    const prepared = await compressOnce(file)
    if (prepared.size > MAX_SEND_BYTES) {
        const mb = (prepared.size / (1024 * 1024)).toFixed(1).replace('.', ',')
        throw new UploadError(
            `Photo trop lourde (${mb} Mo) : ce téléphone n’a pas pu l’alléger. Reprenez-la en qualité normale (pas « haute résolution »), ou faites une capture d’écran de la photo et envoyez la capture.`,
            false,
        )
    }
    const id = await contentId(prepared)
    const siteOk = prepared.size <= SITE_MAX_BYTES
    let lastError: unknown
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
            if (isOffline()) {
                onNotice?.('Réseau coupé : l’envoi reprendra dès qu’il revient…')
                await waitForOnline(WAIT_ONLINE_MAX_MS)
            }
            // La photo est peut-être arrivée alors que la réponse s'est perdue : on vérifie avant de renvoyer
            if (attempt > 1 && id) {
                const found = await alreadyUploaded(id)
                if (found) {
                    sentUrls.set(file, found)
                    onProgress?.(1)
                    onNotice?.(null)
                    return found
                }
            }
            // Un envoi sur deux passe par le site (ou tous, si c'est déjà ce qui a marché)
            const viaSite = siteOk && (preferSite || attempt % 2 === 0)
            const url = viaSite
                ? await sendViaSite(prepared, onProgress)
                : await sendDirect(prepared, await getSignature(id), onProgress)
            if (viaSite && attempt > 1) preferSite = true
            sentUrls.set(file, url)
            onNotice?.(null)
            return url
        } catch (e) {
            lastError = e
            if (!(e instanceof UploadError) || !e.retryable || attempt === MAX_ATTEMPTS) break
            onProgress?.(0)
            onNotice?.('Connexion lente : l’envoi continue, gardez cette page ouverte…')
            await sleep(RETRY_DELAYS_MS[attempt - 1] ?? 10_000)
        }
    }
    onNotice?.(null)
    throw lastError instanceof Error ? lastError : new UploadError('Échec de l’envoi de la photo.', false)
}

/**
 * Envoie plusieurs photos en gardant l'ordre : 2 à la fois, ou 1 à la fois sur connexion lente
 * (ou dès qu'une photo a eu du mal). `onProgress(fraction, terminées, total)`.
 * En cas d'échec, les photos déjà arrivées sont gardées : appuyer de nouveau sur « Publier » n'envoie que les manquantes.
 */
export async function uploadImages(
    files: File[],
    onProgress?: (fraction: number, done: number, total: number) => void,
    onNotice?: UploadNotice,
): Promise<string[]> {
    const fractions: number[] = files.map(f => (sentUrls.has(f) ? 1 : 0))
    let done = fractions.filter(f => f === 1).length
    const report = () => onProgress?.(fractions.reduce((a, b) => a + b, 0) / Math.max(1, files.length), done, files.length)
    const results: string[] = new Array(files.length)
    let next = 0
    let failed = false
    let struggling = isSlowConnection()
    const notice: UploadNotice = m => {
        if (m) struggling = true
        onNotice?.(m)
    }
    const worker = async (lane: number) => {
        while (!failed && next < files.length) {
            // 2e file d'envoi en pause tant que le réseau peine : une photo à la fois passe mieux
            if (lane > 0 && struggling) return
            const i = next++
            try {
                results[i] = await uploadImage(files[i], f => { fractions[i] = f; report() }, notice)
            } catch (e) {
                failed = true
                throw e
            }
            fractions[i] = 1
            done = fractions.filter(f => f === 1).length
            report()
        }
    }
    report()
    try {
        await Promise.all([worker(0), worker(1)])
    } catch (e) {
        const sent = files.filter(f => sentUrls.has(f)).length
        if (e instanceof UploadError && e.retryable && sent > 0 && files.length > 1) {
            throw new UploadError(
                `${e.message}\n\n${sent} photo${sent > 1 ? 's' : ''} sur ${files.length} ${sent > 1 ? 'sont' : 'est'} déjà envoyée${sent > 1 ? 's' : ''} et gardée${sent > 1 ? 's' : ''} : en appuyant de nouveau sur Publier, seules les autres partiront.`,
                true,
            )
        }
        throw e
    }
    return results
}
