import imageCompression from 'browser-image-compression'

/** Forcé à false partout — évite blocages Safari / onglet en arrière-plan (ne pas repasser à true sans test mobile). */
const USE_WEB_WORKER = false

/**
 * Fichiers plus petits : pas touchés (miniatures déjà légères).
 * Au-dessus : compression « ultra-légère » pour faible débit (objectif ~sous 300–400 Ko).
 */
const COMPRESS_IF_LARGER_THAN = 350 * 1024

/** Si après la 1re passe le blob dépasse encore ça, 2e passe plus serrée. */
const TARGET_MAX_BYTES = 450 * 1024

const MAX_SIDE = 1080
const QUALITY = 0.6

/**
 * Compression forte pour uploads rapides sur mobile / 3G.
 * - max côté 1080 px, qualité JPEG ~60 %
 * - GIF : inchangé
 */
export async function compressImageForUpload(file: File): Promise<File> {
    // Certains téléphones donnent un type vide (ou octet-stream) à une vraie photo :
    // on lui redonne son type d'après l'extension, sinon elle partirait sans être allégée.
    if (!file.type || file.type === 'application/octet-stream') {
        const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
        const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ['jpg', 'jpeg'].includes(ext) ? 'image/jpeg' : ''
        if (!mime) return file
        file = new File([file], file.name, { type: mime, lastModified: file.lastModified })
    }
    if (!file.type.startsWith('image/')) {
        return file
    }
    // HEIC/HEIF : souvent non pris en charge par canvas / imageCompression → on envoie le fichier tel quel
    if (file.type === 'image/heic' || file.type === 'image/heif') {
        return file
    }
    if (file.type === 'image/gif') {
        return file
    }
    if (file.size <= COMPRESS_IF_LARGER_THAN) {
        return file
    }

    const optsPass1 = {
        maxSizeMB: 0.35,
        maxWidthOrHeight: MAX_SIDE,
        useWebWorker: USE_WEB_WORKER,
        initialQuality: QUALITY,
        preserveExif: false,
    } as const

    let blob = await imageCompression(file, optsPass1)
    if (!blob || blob.size === 0) {
        return file
    }

    const asFile = (b: Blob) =>
        new File([b], file.name.replace(/\.[^.]+$/, '') || 'image', {
            type: b.type || file.type,
            lastModified: Date.now(),
        })

    if (blob.size > TARGET_MAX_BYTES) {
        const blobAfterPass1 = blob
        const optsPass2 = {
            maxSizeMB: 0.22,
            maxWidthOrHeight: 960,
            useWebWorker: USE_WEB_WORKER,
            initialQuality: 0.52,
            preserveExif: false,
        } as const
        try {
            blob = await imageCompression(asFile(blob), optsPass2)
            if (!blob || blob.size === 0) {
                blob = blobAfterPass1
            }
        } catch {
            blob = blobAfterPass1
        }
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'image'
    const isPng = blob.type === 'image/png'
    const ext = isPng ? 'png' : 'jpg'
    const mime = isPng ? 'image/png' : 'image/jpeg'

    return new File([blob], `${baseName}.${ext}`, {
        type: mime,
        lastModified: Date.now(),
    })
}

/**
 * Photo de pièce d'identité : le texte doit rester lisible pour l'admin,
 * mais le fichier doit passer sur un réseau mobile lent.
 * Côté max 1600 px, ~500 Ko. En cas d'échec (HEIC, navigateur ancien), renvoie le fichier d'origine.
 */
export async function compressDocumentPhoto(file: File): Promise<File> {
    // Certains téléphones donnent un type vide : on se fie alors à l'extension du nom
    const looksLikeImage = file.type.startsWith('image/')
        || (!file.type || file.type === 'application/octet-stream') && /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name)
    if (!looksLikeImage || file.type === 'image/gif') return file
    if (file.size <= 500 * 1024) return file
    try {
        // ~500 Ko, 1600 px : le texte d'une pièce d'identité reste lisible, l'envoi passe en 3G
        const blob = await imageCompression(file, {
            maxSizeMB: 0.5,
            maxWidthOrHeight: 1600,
            useWebWorker: USE_WEB_WORKER,
            initialQuality: 0.8,
            fileType: 'image/jpeg',
            preserveExif: false,
        })
        if (!blob || blob.size === 0 || blob.size >= file.size) return (await downscaleWithCanvas(file)) ?? file
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'document'
        return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
    } catch {
        return (await downscaleWithCanvas(file)) ?? file
    }
}

/**
 * Secours quand la compression habituelle échoue ou n'a rien fait (photo 48–50 Mpx, HEIC sur Safari, délai…) :
 * le navigateur décode la photo lui-même et la redessine en plus petit.
 * Renvoie null si le navigateur n'y arrive pas (on garde alors le fichier d'origine).
 */
export async function downscaleWithCanvas(file: File, maxSide = 1600, quality = 0.75): Promise<File | null> {
    try {
        if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
        const bmp = await createImageBitmap(file)
        const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
        const w = Math.max(1, Math.round(bmp.width * scale))
        const h = Math.max(1, Math.round(bmp.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) { bmp.close?.(); return null }
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, w, h)
        ctx.drawImage(bmp, 0, 0, w, h)
        bmp.close?.()
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
        canvas.width = 0
        canvas.height = 0
        if (!blob || blob.size === 0) return null
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo'
        return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
    } catch {
        return null
    }
}
