-- ============================================================================
-- Recherche intelligente (produits + boutiques)
-- ----------------------------------------------------------------------------
-- Ajoute : accents ignorés (« sac a main » = « sac à main »), pluriel (« robes » = « robe »),
-- mots dans n'importe quel ordre, fautes de frappe (« chausure » → « chaussure »),
-- recherche dans le nom de la boutique, la catégorie, la marque, et recherche de boutiques.
--
-- Sans danger : n'ajoute que 2 extensions standard et 4 fonctions en LECTURE SEULE.
-- Aucune table, colonne ni ligne modifiée. Les fonctions sont « SECURITY INVOKER » :
-- elles voient exactement ce que le visiteur voit déjà (règles RLS inchangées).
-- Tant que ce script n'est pas appliqué, le site utilise une recherche de secours
-- (accents, pluriel, plusieurs mots, boutiques — sans les fautes de frappe).
--
-- À appliquer dans Supabase → SQL Editor → coller → Run. Peut être relancé sans risque.
-- Retour arrière : voir la section « ROLLBACK » en bas.
-- ============================================================================

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Texte normalisé : minuscules, sans accents
create or replace function public.search_norm(t text)
returns text
language sql
immutable
parallel safe
set search_path = public, extensions
as $$
    select lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(t, '')))
$$;

-- Mots utiles de la recherche : sans accents, sans petits mots, pluriel retiré (robes → robe, bijoux → bijou)
create or replace function public.search_tokens(q text)
returns text[]
language sql
immutable
parallel safe
set search_path = public, extensions
as $$
    select coalesce(array_agg(distinct tok), '{}')
    from (
        select case
                   when length(w) > 3 and right(w, 1) in ('s', 'x') then left(w, length(w) - 1)
                   else w
               end as tok
        from regexp_split_to_table(public.search_norm(left(coalesce(q, ''), 200)), '[^a-z0-9]+') as w
        where length(w) >= 2
          and w not in ('de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'en', 'pour',
                        'au', 'aux', 'avec', 'sur', 'par', 'dans', 'mon', 'ma', 'mes')
    ) s
    where tok <> ''
$$;

-- ── Produits ────────────────────────────────────────────────────────────────
-- Renvoie les ids des produits trouvés (page demandée), le score, le total et
-- « approximate » = true quand aucun produit ne contient TOUS les mots
-- (on montre alors ceux qui en contiennent au moins un).
create or replace function public.search_products_smart(
    p_query               text,
    p_category            text    default null,
    p_min_price           numeric default null,
    p_max_price           numeric default null,
    p_in_stock            boolean default false,
    p_promo               boolean default false,
    p_sort                text    default 'relevance',
    p_exclude_categories  text[]  default '{}',
    p_exclude_sellers     uuid[]  default '{}',
    p_limit               int     default 12,
    p_offset              int     default 0
)
returns table (id uuid, score real, total bigint, approximate boolean)
language sql
stable
security invoker
set search_path = public, extensions
as $$
    with toks as (
        select public.search_tokens(p_query) as t
    ),
    base as (
        select
            p.id,
            p.created_at,
            p.price,
            p.views_count,
            public.search_norm(p.name) as n_name,
            public.search_norm(coalesce(nullif(pr.shop_name, ''), nullif(pr.store_name, ''), p.shop)) as n_shop,
            public.search_norm(concat_ws(' ', p.category, p.subcategory, p.brand, p.tags::text)) as n_cat,
            public.search_norm(p.description) as n_desc
        from public.products p
        left join public.profiles pr on pr.id = p.seller_id
        where (p_category is null or p_category = '' or p.category = p_category)
          and (p_min_price is null or p.price >= p_min_price)
          and (p_max_price is null or p.price <= p_max_price)
          and (not coalesce(p_in_stock, false) or p.stock_quantity > 0)
          and (not coalesce(p_promo, false) or (p.promo_percentage > 0 and p.promo_end_date > now()))
          and not (p.category = any (coalesce(p_exclude_categories, '{}')))
          and not (p.seller_id = any (coalesce(p_exclude_sellers, '{}')))
    ),
    scored as (
        select
            b.*,
            (
                select count(*)
                from unnest((select t from toks)) as tk
                where b.n_name like '%' || tk || '%'
                   or b.n_shop like '%' || tk || '%'
                   or b.n_cat  like '%' || tk || '%'
                   or b.n_desc like '%' || tk || '%'
                   or (length(tk) >= 5 and word_similarity(tk, b.n_name || ' ' || b.n_shop || ' ' || b.n_cat) >= 0.5)
            ) as hits,
            (
                select coalesce(sum(
                      case when b.n_name like '%' || tk || '%' then 3   else 0 end
                    + case when b.n_shop like '%' || tk || '%' then 2   else 0 end
                    + case when b.n_cat  like '%' || tk || '%' then 1.5 else 0 end
                    + case when b.n_desc like '%' || tk || '%' then 0.5 else 0 end
                    + case when length(tk) >= 5 then word_similarity(tk, b.n_name) * 2 else 0 end
                ), 0)
                from unnest((select t from toks)) as tk
            )::real as sc
        from base b
    ),
    flags as (
        select
            cardinality((select t from toks)) as n,
            exists (select 1 from scored s where s.hits = cardinality((select t from toks))) as has_full
    ),
    kept as (
        select s.*, not f.has_full as approx
        from scored s, flags f
        where f.n > 0
          and (s.hits = f.n or (not f.has_full and s.hits > 0))
    )
    select
        k.id,
        k.sc,
        count(*) over () as total,
        k.approx
    from kept k
    order by
        case when p_sort = 'price_asc'  then k.price end asc nulls last,
        case when p_sort = 'price_desc' then k.price end desc nulls last,
        case when p_sort = 'popular'    then k.views_count end desc nulls last,
        case when p_sort = 'newest'     then k.created_at end desc nulls last,
        k.hits desc,
        k.sc desc,
        k.views_count desc nulls last,
        k.created_at desc
    limit greatest(1, least(coalesce(p_limit, 12), 100))
    offset greatest(0, coalesce(p_offset, 0))
$$;

-- ── Boutiques ───────────────────────────────────────────────────────────────
create or replace function public.search_shops_smart(p_query text, p_limit int default 6)
returns table (id uuid, name text, city text, avatar_url text, products_count bigint, score real)
language sql
stable
security invoker
set search_path = public, extensions
as $$
    with toks as (
        select public.search_tokens(p_query) as t
    ),
    v as (
        select
            pr.id,
            coalesce(nullif(pr.shop_name, ''), nullif(pr.store_name, '')) as name,
            pr.city,
            pr.avatar_url,
            public.search_norm(concat_ws(' ', pr.shop_name, pr.store_name)) as n_name,
            public.search_norm(concat_ws(' ', pr.shop_category, pr.city)) as n_other
        from public.profiles pr
        where pr.role = 'vendor'
          and coalesce(pr.is_suspended, false) = false
          and coalesce(nullif(pr.shop_name, ''), nullif(pr.store_name, '')) is not null
    ),
    matched as (
        select
            v.*,
            (
                select coalesce(sum(
                      case when v.n_name like '%' || tk || '%' then 3 else 0 end
                    + case when v.n_other like '%' || tk || '%' then 1 else 0 end
                    + word_similarity(tk, v.n_name)
                ), 0)
                from unnest((select t from toks)) as tk
            )::real as sc
        from v
        where cardinality((select t from toks)) > 0
          and not exists (
              select 1
              from unnest((select t from toks)) as tk
              where not (
                    v.n_name like '%' || tk || '%'
                 or v.n_other like '%' || tk || '%'
                 or (length(tk) >= 4 and word_similarity(tk, v.n_name) >= 0.5)
              )
          )
    )
    select
        m.id,
        m.name,
        m.city,
        m.avatar_url,
        (select count(*) from public.products p where p.seller_id = m.id) as products_count,
        m.sc
    from matched m
    order by m.sc desc, m.name
    limit greatest(1, least(coalesce(p_limit, 6), 20))
$$;

grant execute on function public.search_norm(text) to anon, authenticated;
grant execute on function public.search_tokens(text) to anon, authenticated;
grant execute on function public.search_products_smart(text, text, numeric, numeric, boolean, boolean, text, text[], uuid[], int, int) to anon, authenticated;
grant execute on function public.search_shops_smart(text, int) to anon, authenticated;

-- ============================================================================
-- ROLLBACK (si besoin) — le site repasse tout seul sur la recherche de secours :
--   drop function if exists public.search_shops_smart(text, int);
--   drop function if exists public.search_products_smart(text, text, numeric, numeric, boolean, boolean, text, text[], uuid[], int, int);
--   drop function if exists public.search_tokens(text);
--   drop function if exists public.search_norm(text);
-- (les extensions unaccent / pg_trgm peuvent rester, elles sont standard)
-- ============================================================================
