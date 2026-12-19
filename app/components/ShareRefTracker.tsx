'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { recordShareVisit } from '@/app/actions/shares'
import { getOrCreateSessionId } from '@/lib/analytics'

const CODE_RE = /^[a-f0-9]{10}$/

/**
 * Visite arrivée par un lien partagé (?ref=CODE&via=whatsapp) : notée une fois par session.
 * N'affiche rien. Les liens personnels d'e-mail (?me=CODE) ne sont pas des visites de partage.
 */
export default function ShareRefTracker() {
    const pathname = usePathname()
    useEffect(() => {
        try {
            const params = new URLSearchParams(window.location.search)
            const ref = params.get('ref') || ''
            if (!CODE_RE.test(ref)) return
            const key = `mm_share_visit_${ref}`
            if (sessionStorage.getItem(key)) return
            sessionStorage.setItem(key, '1')
            void recordShareVisit({ ref, via: params.get('via') || undefined, page: pathname || '/', sessionId: getOrCreateSessionId() })
        } catch { /* stockage indisponible : on ignore */ }
    }, [pathname])
    return null
}
