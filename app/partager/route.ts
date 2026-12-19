import { NextResponse, type NextRequest } from 'next/server'
import { recordShareClick } from '@/app/actions/shares'

/**
 * Lien « Partager » des e-mails : /partager?c=CODE&to=whatsapp|facebook&u=/chemin
 * Note le clic (traqueur de partages), puis ouvre WhatsApp ou Facebook avec le lien
 * du site portant le code de la personne (?ref=CODE&via=…).
 * Destination toujours fixe (wa.me ou facebook.com) : jamais une adresse fournie dans l'URL.
 */

const SITE = 'https://www.mayombe-market.com'
const CODE_RE = /^[a-f0-9]{10}$/
const MESSAGE = 'J’achète sur Mayombe Market : des boutiques du Congo, paiement Mobile Money, livraison à Brazzaville et Pointe-Noire. Regarde :'

export async function GET(req: NextRequest) {
    const p = req.nextUrl.searchParams
    const code = CODE_RE.test(p.get('c') || '') ? p.get('c')! : null
    const to = p.get('to') === 'facebook' ? 'facebook' : 'whatsapp'
    const rawPath = p.get('u') || '/'
    const path = rawPath.startsWith('/') && !rawPath.startsWith('//') ? rawPath.slice(0, 200) : '/'

    const target = new URL(path, SITE)
    if (code) {
        target.searchParams.set('ref', code)
        target.searchParams.set('via', to)
    }

    await recordShareClick({ code, channel: to, page: '/partager' })

    const dest = to === 'facebook'
        ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(target.toString())}`
        : `https://wa.me/?text=${encodeURIComponent(`${MESSAGE} ${target.toString()}`)}`
    return NextResponse.redirect(dest, 302)
}
