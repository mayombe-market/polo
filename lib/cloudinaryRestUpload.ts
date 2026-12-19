import 'server-only'

import crypto from 'crypto'

/** Même normalisation que l’ancien module — uniquement `process.env`. */
function stripEnv(value: string | undefined): string {
    if (!value) return ''
    let s = value.trim()
    if (
        (s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("'") && s.endsWith("'"))
    ) {
        s = s.slice(1, -1).trim()
    }
    return s
}

/**
 * Identifiants Cloudinary : clés serveur + nom du cloud, ou `CLOUDINARY_URL`.
 * Le cloud name n’est pas secret : si `CLOUDINARY_CLOUD_NAME` est absent, on retombe sur
 * `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` (souvent déjà renseigné pour le front) pour éviter l’erreur
 * « API_KEY + API_SECRET sans cloud name » sur Vercel.
 */
function readCredentials(): { cloud_name: string; api_key: string; api_secret: string } {
    const url = stripEnv(process.env.CLOUDINARY_URL)
    // Turbopack peut inliner process.env.X comme undefined au build — on lit aussi via indexation dynamique
    let cloud_name = stripEnv(process.env.CLOUDINARY_CLOUD_NAME)
        || stripEnv(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME)
        || stripEnv((process.env as Record<string, string | undefined>)['CLOUDINARY_CLOUD_NAME'])
        || stripEnv((process.env as Record<string, string | undefined>)['NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME'])
    const api_key = stripEnv(process.env.CLOUDINARY_API_KEY)
        || stripEnv((process.env as Record<string, string | undefined>)['CLOUDINARY_API_KEY'])
    const api_secret = stripEnv(process.env.CLOUDINARY_API_SECRET)
        || stripEnv((process.env as Record<string, string | undefined>)['CLOUDINARY_API_SECRET'])

    if (cloud_name && api_key && api_secret) {
        return { cloud_name, api_key, api_secret }
    }

    if (url) {
        let u: URL
        try {
            u = new URL(url)
        } catch {
            throw new Error('CLOUDINARY_URL invalide (URL mal formée).')
        }
        if (u.protocol !== 'cloudinary:') {
            throw new Error('CLOUDINARY_URL doit utiliser le schéma cloudinary://')
        }
        const cn = u.hostname
        const key = u.username
        const secret = u.password
        if (!cn || !key || !secret) {
            throw new Error('CLOUDINARY_URL incomplète.')
        }
        return { cloud_name: cn, api_key: key, api_secret: secret }
    }

    throw new Error(
        'Cloudinary : définissez CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET et un nom de cloud (CLOUDINARY_CLOUD_NAME ou NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME), ou uniquement CLOUDINARY_URL (cloudinary://…).',
    )
}

/** Aligné sur `api_string_to_sign` du SDK Cloudinary (signature v2). */
function apiStringToSign(params: Record<string, string | number>): string {
    const pairs = Object.entries(params)
        .map(([k, v]) => [String(k), Array.isArray(v) ? v.join(',') : String(v)] as const)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
    pairs.sort((a, b) => a[0].localeCompare(b[0]))
    return pairs
        .map(([k, v]) => {
            const paramString = `${k}=${v}`
            return paramString.replace(/&/g, '%26')
        })
        .join('&')
}

function apiSignRequest(params: Record<string, string | number>, apiSecret: string): string {
    return crypto.createHash('sha1').update(apiStringToSign(params) + apiSecret).digest('hex')
}

export type CloudinaryUploadSignature = {
    cloudName: string
    apiKey: string
    timestamp: number
    signature: string
    folder: string
}

/** Identifiant de photo = empreinte de son contenu : la même photo garde toujours le même nom. */
export const PHOTO_ID_RE = /^[a-f0-9]{32}$/

/**
 * Signature d'upload direct navigateur → Cloudinary (le secret reste côté serveur).
 * Valable 1 h côté Cloudinary. Avec `publicId` : nom fixe et pas d'écrasement, donc renvoyer
 * la même photo après une coupure ne crée pas de doublon.
 */
export function signCloudinaryUpload(folder = 'products', publicId?: string): CloudinaryUploadSignature & { publicId?: string } {
    const { cloud_name, api_key, api_secret } = readCredentials()
    const timestamp = Math.floor(Date.now() / 1000)
    if (publicId) {
        const signature = apiSignRequest({ folder, overwrite: 'false', public_id: publicId, timestamp }, api_secret)
        return { cloudName: cloud_name, apiKey: api_key, timestamp, signature, folder, publicId }
    }
    const signature = apiSignRequest({ folder, timestamp }, api_secret)
    return { cloudName: cloud_name, apiKey: api_key, timestamp, signature, folder }
}

/** Envoi côté serveur (secours quand le téléphone n'arrive pas à joindre Cloudinary directement). */
export async function uploadPhotoFromServer(file: Blob, folder: string, publicId: string): Promise<string> {
    const { cloud_name, api_key, api_secret } = readCredentials()
    const timestamp = Math.floor(Date.now() / 1000)
    const form = new FormData()
    form.append('file', file)
    form.append('api_key', api_key)
    form.append('timestamp', String(timestamp))
    form.append('folder', folder)
    form.append('public_id', publicId)
    form.append('overwrite', 'false')
    form.append('signature', apiSignRequest({ folder, overwrite: 'false', public_id: publicId, timestamp }, api_secret))
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud_name)}/image/upload`, { method: 'POST', body: form })
    const body = await res.json().catch(() => ({})) as { secure_url?: string; error?: { message?: string } }
    if (!res.ok || !body.secure_url) throw new Error(body.error?.message || `Cloudinary ${res.status}`)
    return body.secure_url
}

/** La photo est-elle déjà arrivée ? (réponse perdue en route sur un réseau faible) */
export async function findUploadedPhoto(folder: string, publicId: string): Promise<string | null> {
    const { cloud_name, api_key, api_secret } = readCredentials()
    const auth = Buffer.from(`${api_key}:${api_secret}`).toString('base64')
    const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud_name)}/resources/image/upload/${folder}/${publicId}`,
        { headers: { Authorization: `Basic ${auth}` }, cache: 'no-store' },
    )
    if (!res.ok) return null
    const body = await res.json().catch(() => ({})) as { secure_url?: string }
    return body.secure_url || null
}
