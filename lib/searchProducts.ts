import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import { getExpiredSellerIds, getSuspendedSellerIds, excludeExpiredSellers } from '@/lib/filterActiveProducts'
import { IMMOBILIER_CATEGORY } from '@/lib/realEstateListing'
import { HIDDEN_CATEGORIES } from '@/lib/hiddenCategories'
import { searchTokens, accentInsensitivePattern, tokenScore } from '@/lib/searchText'

/**
 * Recherche produits.
 * 1. Recherche intelligente en base (RPC search_products_smart : accents, pluriel, ordre des mots,
 *    fautes de frappe, boutique, catégorie) — voir supabase-migration-recherche-intelligente.sql.
 * 2. Tant que le script SQL n'est pas appliqué : recherche de secours (accents, pluriel, ordre des
 *    mots, boutique, catégorie — sans les fautes de frappe).
 */

const ITEMS_PER_PAGE = 12
const FALLBACK_MAX = 300

export type SearchFilters = {
    category?: string
    minPrice?: string | number
    maxPrice?: string | number
    sort?: string
    inStock?: boolean
    filter?: string
}

export type SearchProductsResult = {
    data: any[]
    count: number
    totalPages: number
    currentPage: number
    error: unknown
    /** Aucun produit ne contient tous les mots : résultats proches (au moins un mot). */
    approximate: boolean
}

export type ShopResult = {
    id: string
    name: string
    city: string | null
    avatar_url: string | null
    products_count: number | null
}

// Une fois qu'on sait que les fonctions SQL n'existent pas, on ne les rappelle plus (session).
let smartRpcMissing = false

function isMissingFunction(error: any): boolean {
    if (!error) return false
    const msg = `${error.code || ''} ${error.message || ''}`
    return error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(msg)
}

async function excludedSellerIds(supabase: ReturnType<typeof getSupabaseBrowserClient>): Promise<string[]> {
    const [expiredIds, suspendedIds] = await Promise.all([getExpiredSellerIds(supabase), getSuspendedSellerIds(supabase)])
    return [...new Set([...expiredIds, ...suspendedIds])]
}

/** Filtres communs (catégorie, prix, stock, promo, catégories masquées) sur une requête produits. */
function applyFilters(request: any, filters: SearchFilters) {
    for (const category of HIDDEN_CATEGORIES) request = request.neq('category', category)
    if (filters.category) request = request.eq('category', filters.category)
    if (filters.minPrice) request = request.gte('price', Number(filters.minPrice))
    if (filters.maxPrice) request = request.lte('price', Number(filters.maxPrice))
    if (filters.inStock) request = request.gt('stock_quantity', 0)
    // Filtre « promo » : promo active (pourcentage + date de fin), aligné page d'accueil
    if (filters.filter === 'promo') {
        request = request
            .neq('category', IMMOBILIER_CATEGORY)
            .gt('promo_percentage', 0)
            .gt('promo_end_date', new Date().toISOString())
    }
    return request
}

function applySort(request: any, sort?: string) {
    if (sort === 'price_asc') return request.order('price', { ascending: true })
    if (sort === 'price_desc') return request.order('price', { ascending: false })
    if (sort === 'popular') return request.order('views_count', { ascending: false, nullsFirst: false })
    return request.order('created_at', { ascending: false })
}

/** Ids des boutiques dont le nom contient le mot (avec ou sans accents) — secours sans SQL. */
async function shopIdsForToken(supabase: ReturnType<typeof getSupabaseBrowserClient>, token: string): Promise<string[]> {
    const p = accentInsensitivePattern(token)
    const { data } = await supabase
        .from('profiles')
        .select('id')
        .eq('role', 'vendor')
        .or(`shop_name.imatch.${p},store_name.imatch.${p}`)
        .limit(50)
    return (data || []).map((r: { id: string }) => r.id)
}

async function smartSearchRpc(
    supabase: ReturnType<typeof getSupabaseBrowserClient>,
    query: string,
    filters: SearchFilters,
    page: number,
    limit = ITEMS_PER_PAGE,
): Promise<SearchProductsResult | null> {
    if (smartRpcMissing) return null
    const excluded = await excludedSellerIds(supabase)
    const { data, error } = await supabase.rpc('search_products_smart', {
        p_query: query,
        p_category: filters.category || null,
        p_min_price: filters.minPrice ? Number(filters.minPrice) : null,
        p_max_price: filters.maxPrice ? Number(filters.maxPrice) : null,
        p_in_stock: !!filters.inStock,
        p_promo: filters.filter === 'promo',
        p_sort: filters.sort || 'relevance',
        p_exclude_categories: [...HIDDEN_CATEGORIES, ...(filters.filter === 'promo' ? [IMMOBILIER_CATEGORY] : [])],
        p_exclude_sellers: excluded,
        p_limit: limit,
        p_offset: (page - 1) * limit,
    })
    if (error) {
        if (isMissingFunction(error)) { smartRpcMissing = true; return null }
        throw error
    }
    const rows = (data || []) as Array<{ id: string; total: number; approximate: boolean }>
    const count = rows.length ? Number(rows[0].total) : 0
    let products: any[] = []
    if (rows.length) {
        const { data: prods, error: pErr } = await supabase.from('products').select('*').in('id', rows.map(r => r.id))
        if (pErr) throw pErr
        const byId = new Map((prods || []).map((p: any) => [p.id, p]))
        products = rows.map(r => byId.get(r.id)).filter(Boolean)
    }
    return {
        data: products,
        count,
        totalPages: Math.ceil(count / limit),
        currentPage: page,
        error: null,
        approximate: rows.length ? !!rows[0].approximate : false,
    }
}

async function fallbackSearch(
    supabase: ReturnType<typeof getSupabaseBrowserClient>,
    tokens: string[],
    filters: SearchFilters,
    page: number,
    limit = ITEMS_PER_PAGE,
): Promise<SearchProductsResult> {
    const shopIds = await Promise.all(tokens.map(t => shopIdsForToken(supabase, t)))
    const orParts: string[] = []
    tokens.forEach((t, i) => {
        const p = accentInsensitivePattern(t)
        for (const f of ['name', 'description', 'category', 'subcategory', 'brand', 'shop']) orParts.push(`${f}.imatch.${p}`)
        if (shopIds[i].length) orParts.push(`seller_id.in.(${shopIds[i].join(',')})`)
    })

    let request = supabase.from('products').select('*')
    request = applyFilters(request, filters).or(orParts.join(','))
    request = excludeExpiredSellers(request, await excludedSellerIds(supabase))
    const { data, error } = await request.limit(FALLBACK_MAX)
    if (error) return { data: [], count: 0, totalPages: 0, currentPage: page, error, approximate: false }

    const scored = (data || []).map((p: any) => {
        let hits = 0
        let score = 0
        tokens.forEach((t, i) => {
            const s = tokenScore(t, { name: p.name, shop: p.shop, cat: [p.category, p.subcategory, p.brand].filter(Boolean).join(' '), desc: p.description })
                + (shopIds[i].includes(p.seller_id) ? 2 : 0)
            if (s > 0) hits++
            score += s
        })
        return { p, hits, score }
    })
    const hasFull = scored.some(s => s.hits === tokens.length)
    const kept = scored.filter(s => (hasFull ? s.hits === tokens.length : s.hits > 0))

    const sort = filters.sort || 'relevance'
    kept.sort((a, b) => {
        if (sort === 'price_asc') return (a.p.price ?? 0) - (b.p.price ?? 0)
        if (sort === 'price_desc') return (b.p.price ?? 0) - (a.p.price ?? 0)
        if (sort === 'popular') return (b.p.views_count ?? 0) - (a.p.views_count ?? 0)
        if (sort === 'newest') return String(b.p.created_at).localeCompare(String(a.p.created_at))
        return b.hits - a.hits || b.score - a.score || (b.p.views_count ?? 0) - (a.p.views_count ?? 0)
    })

    const from = (page - 1) * limit
    return {
        data: kept.slice(from, from + limit).map(s => s.p),
        count: kept.length,
        totalPages: Math.ceil(kept.length / limit),
        currentPage: page,
        error: null,
        approximate: !hasFull && kept.length > 0,
    }
}

export const searchProducts = async (query: string, filters: SearchFilters, page: number = 1): Promise<SearchProductsResult> => {
    const supabase = getSupabaseBrowserClient()
    const tokens = searchTokens(query)

    if (tokens.length) {
        try {
            const smart = await smartSearchRpc(supabase, query, filters, page)
            if (smart) return smart
        } catch (error) {
            console.error('[search] recherche intelligente indisponible, secours :', error)
        }
        return fallbackSearch(supabase, tokens, filters, page)
    }

    // Sans texte : catalogue filtré et trié (pagination en base)
    const from = (page - 1) * ITEMS_PER_PAGE
    const to = from + ITEMS_PER_PAGE - 1
    let request = supabase.from('products').select('*', { count: 'exact' })
    request = applySort(applyFilters(request, filters), filters.sort === 'relevance' ? 'newest' : filters.sort)
    request = excludeExpiredSellers(request, await excludedSellerIds(supabase))
    const { data, count, error } = await request.range(from, to)
    return {
        data: data || [],
        count: count || 0,
        totalPages: Math.ceil((count || 0) / ITEMS_PER_PAGE),
        currentPage: page,
        error,
        approximate: false,
    }
}

/** Propositions pendant la frappe (barre de recherche) : quelques produits. */
export async function suggestProducts(query: string, limit = 6): Promise<Array<{ id: string; name: string; category?: string; price?: number; img?: string }>> {
    const tokens = searchTokens(query)
    if (!tokens.length) return []
    const res = await searchProducts(query, { sort: 'relevance' }, 1).catch(() => null)
    return (res?.data || []).slice(0, limit).map((p: any) => ({ id: p.id, name: p.name, category: p.category, price: p.price, img: p.img }))
}

/** Recherche de boutiques (nom, catégorie de boutique, ville). */
export async function searchShops(query: string, limit = 6): Promise<ShopResult[]> {
    const tokens = searchTokens(query)
    if (!tokens.length) return []
    const supabase = getSupabaseBrowserClient()

    if (!smartRpcMissing) {
        const { data, error } = await supabase.rpc('search_shops_smart', { p_query: query, p_limit: limit })
        if (!error) {
            return ((data || []) as any[]).map(r => ({
                id: r.id, name: r.name, city: r.city ?? null, avatar_url: r.avatar_url ?? null,
                products_count: r.products_count == null ? null : Number(r.products_count),
            }))
        }
        if (isMissingFunction(error)) smartRpcMissing = true
        else console.error('[search] boutiques :', error)
    }

    // Secours : chaque mot doit se trouver dans le nom de la boutique (avec ou sans accents)
    let request = supabase
        .from('profiles')
        .select('id, shop_name, store_name, city, avatar_url, is_suspended')
        .eq('role', 'vendor')
    for (const t of tokens) {
        const p = accentInsensitivePattern(t)
        request = request.or(`shop_name.imatch.${p},store_name.imatch.${p}`)
    }
    const { data } = await request.limit(limit * 2)
    return ((data || []) as any[])
        .filter(r => !r.is_suspended && (r.shop_name || r.store_name))
        .slice(0, limit)
        .map(r => ({ id: r.id, name: r.shop_name || r.store_name, city: r.city ?? null, avatar_url: r.avatar_url ?? null, products_count: null }))
}
