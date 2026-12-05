import { createClient } from '@supabase/supabase-js'
import Link from 'next/link'
import CloudinaryImage from '@/app/components/CloudinaryImage'
import { getExpiredSellerIds, getSuspendedSellerIds, excludeExpiredSellers } from '@/lib/filterActiveProducts'
import { isPromoActive, getPromoPrice } from '@/lib/promo'
import { excludeHiddenCategories } from '@/lib/hiddenCategories'
import { formatNumber } from '@/lib/formatNumber'

/** Voir `app/(public)/page.tsx` — pas d’ISR sur le catalogue pour éviter images incohérentes. */
export const dynamic = 'force-dynamic'

export default async function SubCategoryPage({ params }: { params: { id: string } }) {
    const { id } = await params

    const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    )

    const { data: subCategory } = await supabase
        .from('sub_category')
        .select('name')
        .eq('id', id)
        .single()

    const [expiredIds, suspendedIds] = await Promise.all([getExpiredSellerIds(supabase), getSuspendedSellerIds(supabase)])
    const excludedIds = [...new Set([...expiredIds, ...suspendedIds])]
    const { data: products, error } = await excludeExpiredSellers(
        excludeHiddenCategories(supabase.from('products').select('*')).eq('sub_category_uuid', id).order('created_at', { ascending: false }).limit(100),
        excludedIds
    )

    return (
        <div className="max-w-7xl mx-auto px-4 py-12">
            <Link href="/" className="text-sm text-green-600 hover:underline mb-4 inline-block">
                ← Retour à l'accueil
            </Link>

            <h1 className="text-3xl font-bold text-slate-900 dark:text-white mb-8">
                Produits : <span className="text-green-600">{subCategory?.name || 'Chargement...'}</span>
            </h1>

            {products && products.length > 0 ? (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                    {products.map((product: any) => {
                        const hasPromo = isPromoActive(product)
                        const promoPrice = hasPromo ? getPromoPrice(product) : product.price
                        return (
                            <Link
                                href={`/product/${product.id}`}
                                key={product.id}
                                className="group bg-white dark:bg-slate-800 rounded-2xl overflow-hidden shadow-sm border dark:border-slate-700 hover:shadow-lg transition-all block"
                            >
                                <div className="aspect-square overflow-hidden bg-gray-100 dark:bg-slate-900 relative">
                                    <CloudinaryImage
                                        src={
                                            product.img ||
                                            product.image_url ||
                                            (Array.isArray(product.images_gallery) ? product.images_gallery[0] : '') ||
                                            '/placeholder-image.svg'
                                        }
                                        delivery="catalog"
                                        alt={product.name}
                                        fill
                                        sizes="(max-width: 768px) 50vw, 25vw"
                                        className="object-cover group-hover:scale-110 transition-transform duration-500"
                                    />
                                    {hasPromo && (
                                        <div className="absolute top-0 left-0 bg-red-600 text-white font-black uppercase rounded-br-xl px-3 py-2 flex items-center gap-1 z-10">
                                            <span className="text-[9px]">🔥 PROMO</span>
                                            <span className="text-xs">-{product.promo_percentage}%</span>
                                        </div>
                                    )}
                                </div>
                                <div className="p-4">
                                    <h3 className="font-bold text-slate-800 dark:text-gray-200 truncate group-hover:text-green-600 transition-colors">
                                        {product.name}
                                    </h3>
                                    {hasPromo ? (
                                        <div className="mt-1">
                                            <p className="text-slate-400 text-xs line-through">{formatNumber(product.price)} F</p>
                                            <p className="text-red-600 font-black text-lg">{formatNumber(promoPrice)} FCFA</p>
                                        </div>
                                    ) : (
                                        <p className="text-red-600 font-black mt-1 text-lg">{formatNumber(product.price)} FCFA</p>
                                    )}

                                    <div className="w-full mt-4 bg-slate-900 dark:bg-green-600 text-white py-2.5 rounded-xl text-sm text-center font-bold hover:opacity-90 transition-opacity">
                                        Voir les détails
                                    </div>
                                </div>
                            </Link>
                        )
                    })}
                </div>
            ) : (
                <div className="text-center py-20 bg-gray-50 dark:bg-slate-900/50 rounded-3xl border-2 border-dashed border-gray-200 dark:border-slate-800">
                    <p className="text-gray-500 dark:text-gray-400">Aucun produit trouvé dans cette catégorie.</p>
                </div>
            )}
        </div>
    )
}