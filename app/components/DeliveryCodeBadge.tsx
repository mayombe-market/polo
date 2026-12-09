'use client'

import { useState } from 'react'
import { KeyRound, QrCode, X } from 'lucide-react'
import DeliveryQrCode from '@/app/components/DeliveryQrCode'

const HIDDEN_STATUSES = ['delivered', 'rejected', 'cancelled']

/** Code de livraison à donner au vendeur ou au livreur à la réception du colis (tous modes de paiement), en chiffres ou en QR code. */
export default function DeliveryCodeBadge({ order }: { order: { id?: string; payment_method?: string | null; status?: string | null; delivery_code?: string | null } }) {
    const [showQr, setShowQr] = useState(false)
    if (!order.delivery_code || HIDDEN_STATUSES.includes(order.status || '')) return null
    const isCash = order.payment_method === 'cash'
    return (
        <div className="mb-6 rounded-2xl border-2 border-dashed border-amber-300 dark:border-amber-600/60 bg-amber-50 dark:bg-amber-900/15 p-4">
            <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-800/40 flex items-center justify-center flex-shrink-0">
                    <KeyRound size={18} className="text-amber-700 dark:text-amber-300" />
                </div>
                <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300">Code de livraison</p>
                    <p className="font-mono text-2xl font-black tracking-[0.3em] text-amber-900 dark:text-amber-100 select-all">{order.delivery_code}</p>
                    <p className="text-[11px] leading-snug text-amber-800/90 dark:text-amber-200/80 mt-0.5">
                        {isCash
                            ? 'Donnez ce code (ou faites scanner le QR) au vendeur quand vous recevez votre colis et payez en espèces.'
                            : 'Donnez ce code (ou faites scanner le QR) seulement quand vous avez votre colis en main. Jamais avant.'}
                    </p>
                </div>
            </div>
            {order.id && (
                <button
                    type="button"
                    onClick={() => setShowQr(true)}
                    className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs uppercase py-3 transition-colors cursor-pointer"
                >
                    <QrCode size={16} /> Afficher le QR code
                </button>
            )}
            {showQr && order.id && (
                <div
                    className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
                    onClick={() => setShowQr(false)}
                    role="dialog"
                    aria-modal="true"
                    aria-label="QR code de livraison"
                >
                    <div className="relative w-full max-w-sm rounded-3xl bg-white p-6 text-center" onClick={e => e.stopPropagation()}>
                        <button
                            type="button"
                            onClick={() => setShowQr(false)}
                            className="absolute top-3 right-3 w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                            aria-label="Fermer"
                        >
                            <X size={18} />
                        </button>
                        <p className="text-xs font-black uppercase tracking-widest text-amber-700 mb-1">Code de livraison</p>
                        <p className="text-sm text-slate-600 mb-4">Faites scanner ce QR par le vendeur ou le livreur, colis en main.</p>
                        <div className="flex justify-center">
                            <DeliveryQrCode orderId={order.id} code={order.delivery_code} size={260} />
                        </div>
                        <p className="mt-4 font-mono text-3xl font-black tracking-[0.3em] text-slate-900">{order.delivery_code}</p>
                        <p className="mt-2 text-[11px] text-slate-500">Une fois scanné et validé, ce QR ne fonctionne plus.</p>
                    </div>
                </div>
            )}
        </div>
    )
}
