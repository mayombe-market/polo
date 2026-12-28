import Link from 'next/link'
import { BadgeCheck, ChevronRight, Crown, Sparkles, Store, Trophy } from 'lucide-react'
import { catalogImageUrl } from '@/lib/heroImageUrl'
import { formatNumber } from '@/lib/formatNumber'
import type { FeaturedShop, ShowcaseProduct } from '@/lib/homeShowcases'

function Heading({ icon, title, hint, info }: { icon: React.ReactNode; title: string; hint?: string; info?: string }) {
    const row = (
        <div className="flex items-baseline justify-between gap-3">
            <h2 className="flex items-center gap-2 whitespace-nowrap text-xl font-semibold tracking-tight text-neutral-900 md:text-2xl dark:text-white">
                {icon} {title}
                {info && (
                    <span
                        className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-neutral-300 text-[13px] font-bold text-neutral-500 transition-colors group-open:border-orange-500 group-open:bg-orange-500 group-open:text-white dark:border-neutral-600 dark:text-neutral-400"
                        aria-hidden="true"
                    >
                        ?
                    </span>
                )}
            </h2>
            {hint && <span className="whitespace-nowrap text-[13px] font-medium text-orange-600 dark:text-orange-400">{hint}</span>}
        </div>
    )
    if (!info) return <div className="mb-4">{row}</div>
    return (
        <details className="group mb-4">
            <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden" aria-label={`${title} : comment c'est choisi ?`}>
                {row}
            </summary>
            <p className="mt-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-[14px] leading-relaxed text-neutral-800 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-neutral-200">
                {info}
            </p>
        </details>
    )
}

export function NewArrivalsRow({ products }: { products: ShowcaseProduct[] }) {
    if (products.length === 0) return null
    return (
        <section aria-label="Nouvel arrivage">
            <Heading icon={<Sparkles size={20} className="text-emerald-600" aria-hidden="true" />} title="Nouvel arrivage" hint="14 derniers jours" />
            <div className="-mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 [-ms-overflow-style:none] [scrollbar-width:none] sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden">
                {products.map(p => (
                    <Link key={p.id} href={`/product/${p.id}`} className="group w-[42%] flex-none snap-start sm:w-[30%] md:w-[19%] lg:w-[15.5%]">
                        <div className="relative aspect-square overflow-hidden rounded-2xl bg-neutral-100 dark:bg-neutral-800">
                            <img
                                src={catalogImageUrl(p.img, 400)}
                                alt={p.name}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                            <span className="absolute left-2 top-2 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">Nouveau</span>
                        </div>
                        <p className="mt-2 line-clamp-1 text-[14px] text-neutral-900 dark:text-neutral-100">{p.name}</p>
                        <p className="text-[14px] font-bold text-orange-600">{formatNumber(p.price)} FCFA</p>
                        {p.addedLabel && <p className="text-[12px] text-neutral-500">{p.addedLabel}</p>}
                    </Link>
                ))}
            </div>
        </section>
    )
}

const PODIUM = [
    { rank: 2, h: 'h-10', bar: 'bg-neutral-300 text-neutral-800 dark:bg-neutral-700 dark:text-neutral-100', img: 'w-full' },
    { rank: 1, h: 'h-16', bar: 'bg-amber-400 text-amber-950', img: 'w-full ring-2 ring-amber-400' },
    { rank: 3, h: 'h-7', bar: 'bg-orange-300 text-orange-950 dark:bg-orange-400/80', img: 'w-full' },
]

export function ClientsLovePodium({ products }: { products: ShowcaseProduct[] }) {
    if (products.length < 3) return null
    const order = [products[1], products[0], products[2]]
    return (
        <section aria-label="Les clients adorent">
            <Heading icon={<Trophy size={20} className="text-amber-500" aria-hidden="true" />} title="Les clients adorent"
                hint="Top 3"
                info="Ce classement se fait tout seul, avec les vrais chiffres des dernières semaines : le nombre de personnes qui ont regardé le produit, ses commandes (une commande compte bien plus qu'une visite) et les avis des clients. Personne ne peut payer pour être sur le podium. Les 3 produits viennent toujours de 3 boutiques différentes, et le podium change au fil des jours."
            />
            <ol className="mx-auto grid max-w-2xl grid-cols-3 items-end gap-3 md:gap-6">
                {order.map((p, i) => {
                    const cfg = PODIUM[i]
                    return (
                        <li key={p.id} className="text-center" aria-label={`Numéro ${cfg.rank} : ${p.name}`}>
                            <Link href={`/product/${p.id}`} className="group block">
                                {cfg.rank === 1 && <Crown size={22} className="mx-auto mb-1 text-amber-500" aria-hidden="true" />}
                                <div className={`mx-auto aspect-square overflow-hidden rounded-2xl bg-neutral-100 dark:bg-neutral-800 ${cfg.img} ${cfg.rank === 1 ? '' : 'scale-[0.9]'}`}>
                                    <img src={catalogImageUrl(p.img, 400)} alt={p.name} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                                </div>
                                <p className={`mt-2 line-clamp-2 text-[13px] leading-snug text-neutral-900 dark:text-neutral-100 ${cfg.rank === 1 ? 'font-semibold' : ''}`}>{p.name}</p>
                                <p className="text-[13px] font-bold text-orange-600">{formatNumber(p.price)} F</p>
                                {p.shop && <p className="line-clamp-1 text-[11px] text-neutral-500">{p.shop}</p>}
                            </Link>
                            <div className={`mt-2 flex items-center justify-center rounded-t-xl text-lg font-black ${cfg.h} ${cfg.bar}`}>{cfg.rank}</div>
                        </li>
                    )
                })}
            </ol>
        </section>
    )
}

export function FeaturedShopsList({ shops }: { shops: FeaturedShop[] }) {
    if (shops.length === 0) return null
    return (
        <section aria-label="Boutiques à la une">
            <Heading icon={<Store size={20} className="text-sky-600" aria-hidden="true" />} title="Boutiques à la une"
                hint="Vérifiées"
                info="Seules les boutiques vérifiées par Mayombe Market, avec au moins 3 produits en photo, peuvent apparaître ici. Les premières sont celles dont les produits intéressent le plus les clients et dont les fiches sont soignées (plusieurs photos, une description). Personne ne paie pour y être, et l'ordre change un peu chaque jour pour laisser sa chance à chaque boutique."
            />
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {shops.map(s => (
                    <li key={s.id}>
                        <Link
                            href={`/store/${s.id}`}
                            className="flex items-center gap-3 rounded-2xl border border-neutral-200/80 bg-white p-3 transition-colors hover:border-orange-300 dark:border-neutral-800 dark:bg-neutral-900"
                        >
                            {s.avatar ? (
                                <img src={catalogImageUrl(s.avatar, 120)} alt="" className="h-12 w-12 flex-none rounded-full object-cover" loading="lazy" decoding="async" />
                            ) : (
                                <div className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-orange-100 text-lg font-bold text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" aria-hidden="true">
                                    {s.name.charAt(0).toUpperCase()}
                                </div>
                            )}
                            <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-1 truncate text-[15px] font-semibold text-neutral-900 dark:text-white">
                                    <span className="truncate">{s.name}</span>
                                    <BadgeCheck size={16} className="flex-none text-emerald-600" aria-label="Boutique vérifiée" />
                                </p>
                                <p className="text-[12px] text-neutral-500">
                                    {[s.city, `${s.productCount} produits`].filter(Boolean).join(' · ')}
                                </p>
                            </div>
                            <div className="flex flex-none gap-1.5">
                                {s.previews.map((src, i) => (
                                    <img key={src} src={catalogImageUrl(src, 120)} alt="" className={`h-11 w-11 rounded-lg object-cover ${i > 0 ? 'hidden sm:block' : ''}`} loading="lazy" decoding="async" />
                                ))}
                            </div>
                            <ChevronRight size={18} className="flex-none text-neutral-400" aria-hidden="true" />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    )
}
