import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { findUploadedPhoto, PHOTO_ID_RE, uploadPhotoFromServer } from '@/lib/cloudinaryRestUpload'
import { getUploadUser } from '@/lib/uploadAuth'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Limite de Vercel ≈ 4,5 Mo par requête ; les photos allégées font ~0,5 Mo. */
const MAX_BYTES = 4 * 1024 * 1024
const NO_STORE = { 'Cache-Control': 'no-store' }

/**
 * Secours quand le téléphone n'arrive pas à joindre le service photo directement :
 * la photo passe par le site (même adresse que les pages, qui elles se chargent bien).
 * L'identifiant = empreinte du contenu → jamais de doublon, même après plusieurs coupures.
 */
export async function POST(req: Request) {
    const user = await getUploadUser()
    if (!user) return NextResponse.json({ error: 'Session expirée : reconnectez-vous puis réessayez.' }, { status: 401, headers: NO_STORE })

    let file: File | null = null
    try {
        const form = await req.formData()
        const f = form.get('file')
        file = f instanceof File ? f : null
    } catch { /* corps coupé en route */ }
    if (!file || file.size === 0) return NextResponse.json({ error: 'Photo incomplète.' }, { status: 408, headers: NO_STORE })
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Photo trop lourde.' }, { status: 413, headers: NO_STORE })
    if (file.type && !file.type.startsWith('image/')) return NextResponse.json({ error: 'Ce fichier n’est pas une image.' }, { status: 415, headers: NO_STORE })

    const bytes = Buffer.from(await file.arrayBuffer())
    const publicId = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32)
    try {
        const url = await uploadPhotoFromServer(new Blob([bytes], { type: file.type || 'image/jpeg' }), 'products', publicId)
        return NextResponse.json({ secure_url: url }, { headers: NO_STORE })
    } catch (err: unknown) {
        console.error('[api/upload/photo]', err)
        const msg = err instanceof Error ? err.message : ''
        const status = /format|invalid image/i.test(msg) ? 415 : 502
        return NextResponse.json({ error: status === 415 ? 'Format de photo non reconnu. Utilisez une photo JPEG ou PNG.' : 'Le service photo est momentanément indisponible.' }, { status, headers: NO_STORE })
    }
}

/** `?id=` : la photo est-elle déjà arrivée ? (réponse perdue en route) */
export async function GET(req: Request) {
    const user = await getUploadUser()
    if (!user) return NextResponse.json({ error: 'Authentification requise.' }, { status: 401, headers: NO_STORE })
    const id = new URL(req.url).searchParams.get('id') || ''
    if (!PHOTO_ID_RE.test(id)) return NextResponse.json({ url: null }, { status: 400, headers: NO_STORE })
    try {
        return NextResponse.json({ url: await findUploadedPhoto('products', id) }, { headers: NO_STORE })
    } catch {
        return NextResponse.json({ url: null }, { headers: NO_STORE })
    }
}
