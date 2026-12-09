'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2 } from 'lucide-react'
import { confirmDeliveryWithCode } from '@/app/actions/cod'

export default function ConfirmDeliveryButton({ orderId, code }: { orderId: string; code: string }) {
    const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
    const [error, setError] = useState<string | null>(null)

    if (state === 'done') {
        return (
            <div className="rounded-2xl bg-green-50 border border-green-200 p-5">
                <CheckCircle2 size={36} className="text-green-600 mx-auto mb-2" />
                <p className="font-extrabold text-green-800">Commande livrée !</p>
                <p className="text-sm text-green-700 mt-1">La vente compte pour vos badges. Ce QR code ne fonctionne plus.</p>
                <Link href="/vendor/dashboard" className="mt-4 inline-block text-sm font-bold text-green-800 underline">Retour à mes commandes</Link>
            </div>
        )
    }

    return (
        <>
            <button
                type="button"
                disabled={state === 'loading'}
                onClick={async () => {
                    setState('loading'); setError(null)
                    const res = await confirmDeliveryWithCode(orderId, code)
                    if ('error' in res) { setError(res.error); setState('idle') }
                    else setState('done')
                }}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-green-600 hover:bg-green-700 text-white font-extrabold py-4 disabled:opacity-60 cursor-pointer"
            >
                {state === 'loading' ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                Confirmer la livraison
            </button>
            {error && <p role="alert" className="mt-3 text-sm font-bold text-red-600">{error}</p>}
        </>
    )
}
