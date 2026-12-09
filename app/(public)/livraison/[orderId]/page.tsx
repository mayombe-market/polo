import Link from 'next/link'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { CheckCircle2, LogIn, XCircle, Package } from 'lucide-react'
import { formatOrderNumber } from '@/lib/formatOrderNumber'
import { deliveryQrPath } from '@/lib/deliveryQr'
import ConfirmDeliveryButton from './ConfirmDeliveryButton'

export const metadata: Metadata = { title: 'Valider la livraison', robots: { index: false } }
export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function Shell({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-[70vh] flex items-center justify-center bg-[#f7f5f0] px-4 py-10">
            <div className="w-full max-w-md rounded-3xl bg-white border border-stone-100 shadow-sm p-6 text-center">{children}</div>
        </div>
    )
}

function Message({ icon, title, text, ok }: { icon: React.ReactNode; title: string; text: string; ok?: boolean }) {
    return (
        <Shell>
            <div className={`w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center ${ok ? 'bg-green-100 text-green-600' : 'bg-red-50 text-red-500'}`}>{icon}</div>
            <h1 className="text-lg font-extrabold text-stone-900 mb-2">{title}</h1>
            <p className="text-sm text-stone-500 leading-relaxed">{text}</p>
            <Link href="/vendor/dashboard" className="mt-6 inline-block text-sm font-bold text-amber-700 underline">Aller à mes commandes</Link>
        </Shell>
    )
}

/** Page ouverte en scannant le QR code de livraison du client (appareil photo du téléphone du vendeur). */
export default async function DeliveryScanPage({ params, searchParams }: {
    params: Promise<{ orderId: string }>
    searchParams: Promise<{ c?: string }>
}) {
    const { orderId } = await params
    const code = String((await searchParams).c || '').trim().toUpperCase()

    if (!UUID_RE.test(orderId) || !/^[A-Z0-9]{6}$/.test(code)) {
        return <Message icon={<XCircle size={30} />} title="QR code illisible" text="Ce QR code n'est pas un code de livraison Mayombe Market. Tapez plutôt le code à 6 caractères dans vos commandes." />
    }

    const cookieStore = await cookies()
    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
    )
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
        const next = deliveryQrPath(orderId, code)
        return (
            <Shell>
                <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center bg-amber-100 text-amber-700"><LogIn size={28} /></div>
                <h1 className="text-lg font-extrabold text-stone-900 mb-2">Connectez-vous à votre compte vendeur</h1>
                <p className="text-sm text-stone-500 leading-relaxed">Seul le vendeur de cette commande peut valider la livraison. Après la connexion, vous revenez ici.</p>
                <Link href={`/login?next=${encodeURIComponent(next)}`} className="mt-6 flex items-center justify-center gap-2 w-full rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold py-4">
                    <LogIn size={18} /> Me connecter
                </Link>
            </Shell>
        )
    }

    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const [{ data: profile }, { data: order }] = await Promise.all([
        db.from('profiles').select('role').eq('id', user.id).maybeSingle(),
        db.from('orders').select('id, order_number, created_at, status, customer_name, items, order_type').eq('id', orderId).maybeSingle(),
    ])

    const isAdmin = profile?.role === 'admin'
    const items = ((order?.items || []) as Array<{ name?: string; quantity?: number; seller_id?: string } | null>).filter(Boolean) as Array<{ name?: string; quantity?: number; seller_id?: string }>
    const myItems = isAdmin ? items : items.filter(i => i.seller_id === user.id)

    if (!order || (!isAdmin && (profile?.role !== 'vendor' || myItems.length === 0))) {
        return <Message icon={<XCircle size={30} />} title="Commande d'une autre boutique" text="Ce QR code doit être scanné par le vendeur de la commande, connecté à son compte." />
    }
    if (order.status === 'delivered') {
        return <Message ok icon={<CheckCircle2 size={30} />} title="Déjà livrée" text="Cette commande est déjà validée. Ce QR code ne fonctionne plus." />
    }
    if (!['confirmed', 'shipped'].includes(order.status)) {
        return <Message icon={<XCircle size={30} />} title="Livraison pas encore possible" text="Le paiement de cette commande doit d'abord être confirmé (ou la commande acceptée) avant la livraison." />
    }

    const firstName = String(order.customer_name || '').trim().split(/\s+/)[0] || 'le client'
    return (
        <Shell>
            <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center bg-amber-100 text-amber-700"><Package size={28} /></div>
            <p className="text-[11px] font-black uppercase tracking-widest text-amber-700">Commande {formatOrderNumber(order)}</p>
            <h1 className="text-lg font-extrabold text-stone-900 mt-1 mb-4">Remettre le colis à {firstName}</h1>
            <ul className="text-left space-y-1.5 mb-5 rounded-2xl bg-stone-50 p-4">
                {myItems.slice(0, 6).map((it, i) => (
                    <li key={i} className="text-sm text-stone-700 flex justify-between gap-3">
                        <span className="truncate">{it.name || 'Article'}</span>
                        <span className="font-bold shrink-0">×{it.quantity || 1}</span>
                    </li>
                ))}
            </ul>
            <ConfirmDeliveryButton orderId={order.id} code={code} />
            <p className="mt-3 text-[11px] text-stone-400">Validez seulement si le client a bien son colis en main.</p>
        </Shell>
    )
}
