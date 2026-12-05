'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

/**
 * Barre verte en haut de l'écran pendant le passage d'une page à l'autre.
 * Démarre dès qu'on touche un lien interne, avance doucement, se termine quand la nouvelle page est affichée.
 * Un écran d'attente peut la garder affichée : window.dispatchEvent(new CustomEvent('mm-busy', { detail: true|false })).
 * Sécurité : disparaît d'elle-même après 12 s.
 */
export function signalPageBusy(busy: boolean): void {
    window.dispatchEvent(new CustomEvent('mm-busy', { detail: busy }))
}
export default function NavigationProgress() {
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const [progress, setProgress] = useState(0) // 0 = cachée
    const [visible, setVisible] = useState(false)
    const timers = useRef<number[]>([])
    const active = useRef(false)
    const busy = useRef(0)

    const clearTimers = () => {
        timers.current.forEach(t => window.clearTimeout(t))
        timers.current = []
    }

    const finish = () => {
        if (!active.current || busy.current > 0) return
        active.current = false
        clearTimers()
        setProgress(100)
        timers.current.push(window.setTimeout(() => setVisible(false), 250))
        timers.current.push(window.setTimeout(() => setProgress(0), 550))
    }

    const start = () => {
        if (active.current) return
        clearTimers()
        active.current = true
        setVisible(true)
        setProgress(8)
        // Avance vite au début puis ralentit, sans jamais atteindre 100 % avant la fin réelle
        let p = 8
        const tick = () => {
            p = p + (90 - p) * 0.12
            setProgress(p)
            timers.current.push(window.setTimeout(tick, 220))
        }
        timers.current.push(window.setTimeout(tick, 120))
        timers.current.push(window.setTimeout(() => { busy.current = 0; finish() }, 12000))
    }

    // Fin : la nouvelle page (chemin ou paramètres) est affichée
    useEffect(() => {
        finish()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname, searchParams])

    // Début : clic sur un lien interne vers une autre page
    useEffect(() => {
        const onClick = (e: MouseEvent) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
            const a = (e.target as Element | null)?.closest?.('a')
            if (!a || !a.href) return
            if (a.target && a.target !== '_self') return
            if (a.hasAttribute('download')) return
            let url: URL
            try { url = new URL(a.href, window.location.href) } catch { return }
            if (url.origin !== window.location.origin) return
            if (url.pathname === window.location.pathname && url.search === window.location.search) return
            start()
        }
        const onBusy = (e: Event) => {
            const on = (e as CustomEvent<boolean>).detail
            busy.current = Math.max(0, busy.current + (on ? 1 : -1))
            if (on) start()
            else finish()
        }
        document.addEventListener('click', onClick)
        window.addEventListener('mm-busy', onBusy)
        return () => {
            document.removeEventListener('click', onClick)
            window.removeEventListener('mm-busy', onBusy)
            clearTimers()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    if (progress === 0) return null

    return (
        <div
            aria-hidden="true"
            className="fixed top-0 left-0 right-0 z-[9999] h-[3px] pointer-events-none"
            style={{ opacity: visible ? 1 : 0, transition: 'opacity 300ms ease' }}
        >
            <div
                className="h-full rounded-r-full"
                style={{
                    width: `${progress}%`,
                    background: 'linear-gradient(90deg, #16934E, #22C55E 70%, #F5A524)',
                    boxShadow: '0 0 8px rgba(34,197,94,0.6)',
                    transition: 'width 220ms ease-out',
                }}
            />
        </div>
    )
}
