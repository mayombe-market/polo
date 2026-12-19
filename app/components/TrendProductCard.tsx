'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { withCloudinaryCatalogThumb } from '@/lib/cloudinaryImageUrl'
import CardImageSlideshow, { extraCardPhotos } from '@/app/components/CardImageSlideshow'
import { catalogImageUrl } from '@/lib/heroImageUrl'
import { isPromoActive, getPromoPrice } from '@/lib/promo'
import { normalizeProductImageUrl } from '@/lib/resolveProductImageUrl'
import type { ProductCardProduct } from '@/app/components/ProductCard'
import { formatNumber } from '@/lib/formatNumber'
import { rememberProductPreview } from '@/lib/productPreview'
import ProductCityLine from '@/app/components/ProductCityLine'

const PLACEHOLDER_IMG = '/placeholder-image.svg'

function firstGalleryUrl(g: unknown): string {
    if (!Array.isArray(g) || g.length === 0) return ''
    const first = g[0]
    return typeof first === 'string' ? first.trim() : ''
}

function resolveImageSrc(p: ProductCardProduct): string {
    const candidates = [p.img, p.image_url, firstGalleryUrl(p.images_gallery)]
    for (const c of candidates) {
        const t = (c || '').trim()
        if (!t) continue
        const url = normalizeProductImageUrl(t)
        if (url.length > 0) return url
    }
    return PLACEHOLDER_IMG
}

/** Étoiles réelles (moyenne des avis, arrondie à la demi-étoile près visuellement par remplissage). */
function RatingStars({ value }: { value: number }) {
    return (
        <div className="flex shrink-0 items-center gap-px" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, i) => (
                <svg
                    key={i}
                    className={`h-3 w-3 ${value >= i + 0.5 ? 'text-[#eab308]' : 'text-neutral-300 dark:text-neutral-600'}`}
                    viewBox="0 0 24 24"
                    fill="currentColor"
                >
                    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                </svg>
            ))}
        </div>
    )
}

export type TrendProductCardProps = {
    product: ProductCardProduct
    aboveFold?: boolean
}

export default function TrendProductCard({ product, aboveFold = false }: TrendProductCardProps) {
    const hasPromo = isPromoActive(product as Parameters<typeof isPromoActive>[0])
    const basePrice = typeof product.price === 'number' && Number.isFinite(product.price) ? product.price : 0
    const promoPrice = hasPromo ? getPromoPrice(product as Parameters<typeof getPromoPrice>[0]) : basePrice
    const imageSrc = resolveImageSrc(product)
    const displayUrl = useMemo(() => catalogImageUrl(withCloudinaryCatalogThumb(imageSrc)), [imageSrc])
    const [imgBroken, setImgBroken] = useState(false)

    useEffect(() => {
        setImgBroken(false)
    }, [displayUrl])

    const onImgError = useCallback(() => {
        setImgBroken(true)
    }, [])

    const imgSrc = imgBroken ? PLACEHOLDER_IMG : displayUrl
    const extraPhotos = useMemo(() => (imgBroken ? [] : extraCardPhotos(displayUrl, product.images_gallery)), [imgBroken, displayUrl, product.images_gallery])
    const displayName = product.name?.trim() || 'Produit'
    const views = typeof product.views_count === 'number' && Number.isFinite(product.views_count) ? product.views_count : 0
    const socialLabel =
        views > 0 ? `${formatNumber(views)} vues` : 'Nouveau sur Mayombe'
    const ratingCount = typeof product.rating_count === 'number' ? product.rating_count : 0
    const ratingAvg = typeof product.rating_avg === 'number' ? product.rating_avg : 0
    const shopLabel = product.shop_label?.trim() || ''

    return (
        <Link
            href={`/product/${product.id}`}
            onClick={() => rememberProductPreview({ id: String(product.id), name: displayName, price: hasPromo ? promoPrice : basePrice, image: imgSrc, category: product.category?.trim() || '' })}
            className="flex h-full min-h-0 flex-col rounded-xl border border-neutral-200/90 bg-white p-3 shadow-sm transition-shadow duration-200 hover:shadow-md dark:border-neutral-700 dark:bg-neutral-900"
        >
            <div className="relative aspect-square overflow-hidden rounded-lg bg-white dark:bg-neutral-950">
                <CardImageSlideshow
                    key={`${product.id}-${imgSrc}`}
                    mainSrc={imgSrc}
                    extras={extraPhotos}
                    alt={displayName}
                    className="absolute inset-0 h-full w-full object-contain object-center bg-white dark:bg-neutral-950"
                    aboveFold={aboveFold}
                    onMainError={onImgError}
                />
            </div>

            <div className="mt-3 flex min-h-0 flex-1 flex-col">
                <h3 className="line-clamp-2 min-h-[2.5rem] text-left text-[13px] font-semibold leading-snug tracking-tight text-neutral-900 dark:text-neutral-100">
                    {displayName}
                </h3>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                    {ratingCount > 0 && (
                        <>
                            <RatingStars value={ratingAvg} />
                            <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                                {ratingAvg.toLocaleString('fr-FR')} ({ratingCount} avis)
                            </span>
                        </>
                    )}
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">{socialLabel}</span>
                </div>

                {shopLabel && (
                    <p className="mt-2 truncate text-[11px] leading-snug text-neutral-700 dark:text-neutral-300">
                        Boutique <span className="font-bold text-neutral-900 dark:text-white">{shopLabel}</span>
                    </p>
                )}

                <div className="mt-auto pt-3">
                    {hasPromo ? (
                        <div className="space-y-0.5">
                            <p className="text-[11px] text-neutral-500">
                                <span className="line-through">{formatNumber(basePrice)} FCFA</span>
                                <span className="ml-1.5 text-neutral-400">Prix indicatif</span>
                            </p>
                            <p className="text-xl font-bold tabular-nums text-red-600 dark:text-red-500">
                                {formatNumber(promoPrice)}{' '}
                                <span className="text-sm font-bold">FCFA</span>
                            </p>
                        </div>
                    ) : (
                        <p className="text-xl font-bold tabular-nums text-red-600 dark:text-red-500">
                            {formatNumber(basePrice)}{' '}
                            <span className="text-sm font-bold">FCFA</span>
                        </p>
                    )}
                    <ProductCityLine productId={product.id} className="mt-2" />
                </div>
            </div>
        </Link>
    )
}
