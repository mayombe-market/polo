import qrcode from 'qrcode-generator'
import { deliveryQrUrl } from '@/lib/deliveryQr'

/** Grand QR code du code de livraison (rendu SVG, fonctionne côté serveur et navigateur). */
export default function DeliveryQrCode({ orderId, code, size = 200 }: { orderId: string; code: string; size?: number }) {
    const qr = qrcode(0, 'M')
    qr.addData(deliveryQrUrl(orderId, code))
    qr.make()
    const n = qr.getModuleCount()
    const quiet = 2
    let d = ''
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`
        }
    }
    const total = n + quiet * 2
    return (
        <svg
            viewBox={`0 0 ${total} ${total}`}
            width={size}
            height={size}
            role="img"
            aria-label="QR code de livraison à faire scanner par le vendeur"
            className="rounded-xl bg-white"
            shapeRendering="crispEdges"
        >
            <rect width={total} height={total} fill="#fff" />
            <path d={d} fill="#000" />
        </svg>
    )
}
