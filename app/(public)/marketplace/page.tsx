import { createClient } from '@supabase/supabase-js'
import ClientHomePage from '../ClientHomePage'
import { getExpiredSellerIds, getSuspendedSellerIds, excludeExpiredSellers } from '@/lib/filterActiveProducts'
import { IMMOBILIER_CATEGORY } from '@/lib/realEstateListing'
import { mergeHeroSlides } from '@/lib/mergeHeroSlides'
import { pickHeroProducts } from '@/lib/heroProductSlides'
import { pickFeaturedShops, pickNewArrivals, pickPodium, type ShowcaseCandidate } from '@/lib/homeShowcases'
import { MAX_HERO_SLIDES } from '@/lib/adCampaignPricing'
import { heroImageUrl, heroImageSrcSet } from '@/lib/heroImageUrl'
import { pickSideHighlightPair } from '@/lib/homeHighlights'
import { isHiddenCategory } from '@/lib/hiddenCategories'
import { aggregateRatings, capPerShop, countRecentOrders, countRecentViewers, rankTrends } from '@/lib/homeRanking'

/** Produits affichés au départ (le reste se charge à la demande) */
const TREND_LIMIT = 16
const NEW_PRODUCTS_LIMIT = 12
/** Nouveautés lues d'un coup pour appliquer « 2 par boutique » sur la 1re page */
const NEW_PRODUCTS_SCAN = 36
/** Produits candidats au « Coup de cœur » (le catalogue entier tant qu'il est petit) */
const TREND_CANDIDATES = 200

export const revalidate = 30

export default async function MarketplacePage() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const serviceSupabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const [expiredIds, suspendedIds] = await Promise.all([
    getExpiredSellerIds(supabase),
    getSuspendedSellerIds(supabase),
  ])
  const excludedIds = [...new Set([...expiredIds, ...suspendedIds])]

  const now = new Date()
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
  const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString()
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString()

  // Toutes les requêtes en un seul round-trip (produits + compteurs estimatifs).
  const [
    { data: ads },
    heroCampRes,
    tileCampRes,
    { data: topProducts },
    { data: categories },
    { data: newProductsScan },
    { data: popularProducts },
    { data: promoProducts },
    { data: trendCandidates },
    { data: homeReviews },
    productsCountRes,
    vendorsCountRes,
    { data: platformReviews },
    recentViewsRes,
    recentOrdersRes,
    reviewRowsRes,
  ] = await Promise.all([
    supabase.from('ads').select('id, img, title, link_url, is_active, position').eq('is_active', true).order('position', { ascending: true }).limit(10),
    supabase.from('vendor_ad_campaigns').select('id, title, description, image_url, link_url, display_order').eq('placement', 'hero').order('display_order', { ascending: true }),
    supabase.from('vendor_ad_campaigns').select('id, title, description, image_url, link_url, display_order').eq('placement', 'tile').order('display_order', { ascending: true }),
    excludeExpiredSellers(
      supabase.from('products').select('id, name, price, shop, loc, views_count, img, images_gallery, sub_id, sub_category_uuid, created_at, seller_id, promo_percentage, promo_start_date, promo_end_date').neq('category', IMMOBILIER_CATEGORY).neq('category', 'Pâtisserie & Traiteur').neq('category', 'Alimentation & Boissons').gte('created_at', sevenDaysAgo).order('views_count', { ascending: false }).limit(5),
      excludedIds
    ),
    supabase.from('category').select('id, name, img'),
    excludeExpiredSellers(
      supabase.from('products').select('id, name, price, description, img, images_gallery, category, stock_quantity, has_stock, seller_id, promo_percentage, promo_start_date, promo_end_date, created_at').neq('category', IMMOBILIER_CATEGORY).neq('category', 'Pâtisserie & Traiteur').neq('category', 'Alimentation & Boissons').order('created_at', { ascending: false }).limit(NEW_PRODUCTS_SCAN),
      excludedIds
    ),
    excludeExpiredSellers(
      supabase.from('products').select('id, name, price, description, img, images_gallery, category, stock_quantity, has_stock, views_count, seller_id, promo_percentage, promo_start_date, promo_end_date, created_at').neq('category', IMMOBILIER_CATEGORY).neq('category', 'Pâtisserie & Traiteur').neq('category', 'Alimentation & Boissons').order('views_count', { ascending: false }).limit(8),
      excludedIds
    ),
    excludeExpiredSellers(
      supabase.from('products').select('id, name, price, description, img, images_gallery, category, stock_quantity, has_stock, seller_id, promo_percentage, promo_start_date, promo_end_date, created_at').neq('category', IMMOBILIER_CATEGORY).neq('category', 'Pâtisserie & Traiteur').neq('category', 'Alimentation & Boissons').gt('promo_percentage', 0).gt('promo_end_date', now.toISOString()).order('created_at', { ascending: false }).limit(8),
      excludedIds
    ),
    excludeExpiredSellers(
      supabase.from('products').select('id, name, price, description, img, images_gallery, category, stock_quantity, has_stock, views_count, seller_id, promo_percentage, promo_start_date, promo_end_date, created_at, seller:profiles!seller_id(shop_name, store_name, city, avatar_url, verification_status)').neq('category', IMMOBILIER_CATEGORY).neq('category', 'Pâtisserie & Traiteur').neq('category', 'Alimentation & Boissons').order('created_at', { ascending: false }).limit(TREND_CANDIDATES),
      excludedIds
    ),
    supabase.from('reviews').select('id, rating, content, user_name, created_at, products:product_id(name, img, category)').gte('rating', 4).not('content', 'is', null).order('created_at', { ascending: false }).limit(8),
    // Compteurs estimatifs (pg_stats, ~1 ms vs ~80 ms COUNT exact) — suffisants pour affichage.
    supabase.from('products').select('*', { count: 'estimated', head: true }),
    supabase.from('profiles').select('*', { count: 'estimated', head: true }).eq('role', 'vendor'),
    // Avis plateforme — service_role pour bypasser RLS (auth.uid() = user_id)
    serviceSupabase.from('ratings').select('id, platform_rating, comment, created_at, profiles:user_id(full_name)').not('platform_rating', 'is', null).not('comment', 'is', null).gte('platform_rating', 1).order('created_at', { ascending: false }).limit(10),
    // Signaux du classement « Coup de cœur » (lecture seule)
    serviceSupabase.from('analytics_events').select('product_id, session_id').eq('event_type', 'product_view').gte('created_at', fourteenDaysAgo).not('product_id', 'is', null).limit(20000),
    serviceSupabase.from('orders').select('items, product_id').gte('created_at', thirtyDaysAgo).not('status', 'in', '(rejected,cancelled)').limit(5000),
    serviceSupabase.from('reviews').select('product_id, rating').limit(20000),
  ])

  // ── « Coup de cœur » : intérêt récent + commandes + vrais avis + nouveauté, 2 produits max par boutique ──
  const ratings = aggregateRatings(reviewRowsRes.data || [])
  type SellerJoin = { shop_name?: string | null; store_name?: string | null; city?: string | null; avatar_url?: string | null; verification_status?: string | null }
  type TrendCandidate = { id: string; seller_id: string | null; seller?: SellerJoin | SellerJoin[] | null } & Record<string, unknown>
  const rankSignals = {
    recentViewers: countRecentViewers(recentViewsRes.data || []),
    recentOrders: countRecentOrders(recentOrdersRes.data || []),
    ratings,
  }
  const trendProducts = rankTrends((trendCandidates || []) as TrendCandidate[], rankSignals, TREND_LIMIT).map(({ seller, ...p }) => {
    const shop = Array.isArray(seller) ? seller[0] : seller
    const r = ratings.get(p.id)
    return {
      ...p,
      shop_label: shop?.shop_name?.trim() || shop?.store_name?.trim() || null,
      rating_avg: r ? Math.round(r.avg * 10) / 10 : null,
      rating_count: r?.count ?? 0,
    }
  })

  // ── « Dernières arrivées » : les plus récentes, 2 max par boutique sur la 1re page (les autres suivent) ──
  const newScanned = newProductsScan || []
  const { picked: newProducts, rest: newProductsQueue } = capPerShop(newScanned, NEW_PRODUCTS_LIMIT, 2, false)

  const totalProducts = productsCountRes.count ?? 0
  const totalVendors = vendorsCountRes.count ?? 0

  const heroCampaignRows = heroCampRes.error ? [] : heroCampRes.data ?? []
  const tileCampaignRows = tileCampRes.error ? [] : tileCampRes.data ?? []

  // Seuls 2 produits de ces listes sont affichés : on ne les envoie pas en entier au navigateur
  const sideHighlightPair = pickSideHighlightPair(
    [...(popularProducts || []), ...(newProducts || []), ...(promoProducts || []), ...(topProducts || [])],
    trendProducts
  )

  // Carrousel : campagnes vendeurs, bannières admin internes, puis de vrais produits (sélection du jour)
  const showcaseCandidates: ShowcaseCandidate[] = ((trendCandidates || []) as TrendCandidate[]).map(({ seller, ...p }) => {
    const shop = Array.isArray(seller) ? seller[0] : seller
    return {
      ...(p as ShowcaseCandidate),
      id: p.id,
      seller_id: p.seller_id,
      shop_label: shop?.shop_name?.trim() || shop?.store_name?.trim() || null,
      city: shop?.city?.trim() || null,
      avatar_url: shop?.avatar_url?.trim() || null,
      verified: shop?.verification_status === 'verified',
    }
  })
  const heroProducts = pickHeroProducts(showcaseCandidates, rankSignals, MAX_HERO_SLIDES)
  // Vitrines : Nouvel arrivage, podium « Les clients adorent », Boutiques à la une
  const nowMs = now.getTime()
  const showcases = {
    newArrivals: pickNewArrivals(showcaseCandidates, nowMs),
    podium: pickPodium(showcaseCandidates, rankSignals, nowMs),
    shops: pickFeaturedShops(showcaseCandidates, rankSignals, nowMs),
  }
  const heroSlides = mergeHeroSlides(ads || [], heroCampaignRows, heroProducts)
  const firstHeroImg = heroSlides[0]?.img
  const heroPreloadHref = firstHeroImg ? heroImageUrl(firstHeroImg, 960) : null
  const heroPreloadSrcSet = firstHeroImg ? heroImageSrcSet(firstHeroImg) : null

  return (
    <main className="min-h-screen flex flex-col">
      {heroPreloadHref ? (
        <link
          rel="preload"
          as="image"
          href={heroPreloadHref}
          imageSrcSet={heroPreloadSrcSet ?? undefined}
          imageSizes="(max-width: 768px) 100vw, 54vw"
          fetchPriority="high"
        />
      ) : null}
      <div className="flex-grow">
        <ClientHomePage
          heroSlides={heroSlides}
          tileCampaigns={tileCampaignRows}
          categories={(categories || []).filter(c => !isHiddenCategory(c.name))}
          newProducts={newProducts}
          newProductsQueue={newProductsQueue}
          newProductsDbOffset={newScanned.length}
          newProductsDbHasMore={newScanned.length >= NEW_PRODUCTS_SCAN}
          newProductsPageSize={NEW_PRODUCTS_LIMIT}
          sideHighlightPair={sideHighlightPair}
          spotlightPair={topProducts && topProducts.length >= 2 ? [topProducts[0], topProducts[1]] : null}
          hasActivePromo={(promoProducts || []).length > 0}
          trendProducts={trendProducts}
          showcases={showcases}
          homeReviews={homeReviews || []}
          platformReviews={platformReviews || []}
          totalProducts={totalProducts}
          totalVendors={totalVendors}
        />
      </div>
    </main>
  )
}
