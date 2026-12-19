import { NextResponse } from 'next/server'
import { PHOTO_ID_RE, signCloudinaryUpload } from '@/lib/cloudinaryRestUpload'
import { getUploadUser } from '@/lib/uploadAuth'

export const runtime = 'nodejs'

/**
 * Autorise un upload direct navigateur → Cloudinary (l'image ne transite pas par Vercel).
 * Corps optionnel `{ publicId }` (empreinte de la photo) : nom fixe, pas de doublon si la photo est renvoyée.
 */
export async function POST(req: Request) {
    const user = await getUploadUser()
    if (!user) {
        return NextResponse.json({ error: 'Authentification requise.' }, { status: 401 })
    }
    const body = await req.json().catch(() => ({})) as { publicId?: unknown }
    const publicId = typeof body.publicId === 'string' && PHOTO_ID_RE.test(body.publicId) ? body.publicId : undefined

    try {
        return NextResponse.json(signCloudinaryUpload('products', publicId), {
            headers: { 'Cache-Control': 'no-store' },
        })
    } catch (err: unknown) {
        console.error('[api/upload/sign]', err)
        return NextResponse.json({ error: 'Envoi d’images indisponible (configuration serveur).' }, { status: 500 })
    }
}
