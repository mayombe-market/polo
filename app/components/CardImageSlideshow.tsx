'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { withCloudinaryCatalogThumb } from '@/lib/cloudinaryImageUrl'
import { catalogImageUrl } from '@/lib/heroImageUrl'
import { normalizeProductImageUrl } from '@/lib/resolveProductImageUrl'

/** Une nouvelle photo toutes les 3 s. */
const SLIDE_MS = 3000
/** Au plus 4 photos par carte (la 1re + 3 de la galerie). */
const MAX_PHOTOS = 4

/** Photos supplémentaires d'un produit (sans la principale, sans doublon), en URL vignette. */
export function extraCardPhotos(mainUrl: string, gallery: unknown): string[] {
    if (!Array.isArray(gallery)) return []
    const seen = new Set([mainUrl])
    const out: string[] = []
    for (const g of gallery) {
        if (typeof g !== 'string' || !g.trim()) continue
        const raw = normalizeProductImageUrl(g.trim())
        if (!raw) continue
        const url = catalogImageUrl(withCloudinaryCatalogThumb(raw))
        if (seen.has(url)) continue
        seen.add(url)
        out.push(url)
        if (out.length >= MAX_PHOTOS - 1) break
    }
    return out
}

/** Économie de données (forfait limité, 2G) ou animations réduites : pas de défilement. */
function canAnimate(): boolean {
    if (typeof window === 'undefined') return false
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (c?.saveData || ['slow-2g', '2g'].includes(c?.effectiveType || '')) return false
    return true
}

type Props = {
    /** URL déjà prête de la photo principale (celle affichée sans défilement). */
    mainSrc: string
    extras: string[]
    alt: string
    className: string
    aboveFold?: boolean
    onMainError?: () => void
}

/**
 * Photo de carte produit qui passe toute seule à la photo suivante toutes les 3 s,
 * seulement quand la carte est bien visible à l'écran. La photo suivante n'est téléchargée
 * qu'au moment d'être montrée, et seulement si elle s'est bien chargée.
 */
export default function CardImageSlideshow({ mainSrc, extras, alt, className, aboveFold, onMainError }: Props) {
    const photos = useMemo(() => [mainSrc, ...extras], [mainSrc, extras])
    const [shown, setShown] = useState(0)
    const [ready, setReady] = useState<Set<number>>(() => new Set([0]))
    const shownRef = useRef(0)
    const readyRef = useRef<Set<number>>(new Set([0]))
    const boxRef = useRef<HTMLDivElement>(null)
    const visibleRef = useRef(false)

    const show = useCallback((i: number) => { shownRef.current = i; setShown(i) }, [])
    const markReady = useCallback((i: number, ok: boolean) => {
        const n = new Set(readyRef.current)
        if (ok) n.add(i); else n.delete(i)
        readyRef.current = n
        setReady(n)
    }, [])

    useEffect(() => {
        readyRef.current = new Set([0])
        setReady(readyRef.current)
        show(0)
    }, [photos, show])

    useEffect(() => {
        if (photos.length < 2 || !canAnimate()) return
        const box = boxRef.current
        if (!box || typeof IntersectionObserver === 'undefined') return
        let loading = false
        const broken = new Set<number>()
        const advance = () => {
            if (loading || !visibleRef.current || document.visibilityState !== 'visible') return
            let next = (shownRef.current + 1) % photos.length
            while (next !== 0 && broken.has(next)) next = (next + 1) % photos.length
            if (next === 0 || readyRef.current.has(next)) return show(next)
            // Télécharge la suivante ; on ne l'affiche qu'une fois arrivée (sinon on reste sur la photo actuelle)
            loading = true
            const img = new Image()
            img.onload = () => {
                loading = false
                markReady(next, true)
                if (visibleRef.current) show(next)
            }
            img.onerror = () => {
                loading = false
                broken.add(next) // photo introuvable : on ne la montrera pas
            }
            img.src = photos[next]
        }
        const io = new IntersectionObserver(
            ([entry]) => { visibleRef.current = entry.isIntersecting && entry.intersectionRatio >= 0.6 },
            { threshold: [0, 0.6, 1] },
        )
        io.observe(box)
        // Départ décalé : toutes les cartes ne changent pas en même temps
        let interval: ReturnType<typeof setInterval> | undefined
        const start = setTimeout(() => { interval = setInterval(advance, SLIDE_MS) }, Math.floor(Math.random() * 1500))
        return () => {
            io.disconnect()
            clearTimeout(start)
            clearInterval(interval)
        }
    }, [photos, show, markReady])

    return (
        <div ref={boxRef} className="absolute inset-0">
            {photos.map((src, i) =>
                i === 0 || ready.has(i) ? (
                    <img
                        key={`${i}-${src}`}
                        src={src}
                        alt={i === 0 ? alt : ''}
                        aria-hidden={i === 0 ? undefined : true}
                        className={`${className} transition-opacity duration-700 ${i === shown ? 'opacity-100' : 'opacity-0'}`}
                        loading={i === 0 && aboveFold ? 'eager' : 'lazy'}
                        fetchPriority={i === 0 && aboveFold ? 'high' : undefined}
                        decoding="async"
                        onError={i === 0 ? onMainError : () => { markReady(i, false); if (shownRef.current === i) show(0) }}
                    />
                ) : null,
            )}
            {photos.length > 1 && ready.size > 1 && (
                <div className="pointer-events-none absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 gap-1" aria-hidden="true">
                    {photos.map((_, i) => (
                        <span
                            key={i}
                            className={`h-1.5 rounded-full bg-white shadow transition-all duration-300 ${i === shown ? 'w-3.5 opacity-100' : 'w-1.5 opacity-60'}`}
                        />
                    ))}
                </div>
            )}
        </div>
    )
}
