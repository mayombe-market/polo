-- ═══════════════════════════════════════════════════════════════════════════
-- Mayombe Market — MAYOMBE CONFIANCE (badges, ventes réussies, avis clients)
-- Date : 2026-12-08
--
-- 100 % additif : aucune table, ligne ni colonne supprimée.
--   • ratings : colonnes ajoutées (vendeur, réponse, signalement, modération)
--     + les 5 avis existants rattachés à leur vendeur (seller_id).
--   • « un avis par commande » devient « un avis par commande ET par vendeur ».
--   • la règle qui laissait un client écrire directement un avis (sur n'importe
--     quelle commande) est retirée : les avis passent par le serveur, qui vérifie
--     que la commande est bien livrée et appartient au client.
--   • 3 nouvelles tables : demandes de rencontre, badges manuels, journal admin.
--   • 2 fonctions de lecture : statistiques de confiance + avis d'une boutique.
--
-- Relançable sans risque (IF NOT EXISTS / OR REPLACE).
-- À exécuter dans Supabase : SQL Editor → New query → Coller → Run
-- Puis m'envoyer le résultat des 3 requêtes de vérification en bas.
-- ═══════════════════════════════════════════════════════════════════════════

BEGIN;

-- ─── 1. Avis : nouvelles colonnes ─────────────────────────────────────────
ALTER TABLE public.ratings
    ADD COLUMN IF NOT EXISTS seller_id         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS vendor_reply      text,
    ADD COLUMN IF NOT EXISTS vendor_reply_at   timestamptz,
    ADD COLUMN IF NOT EXISTS status            text NOT NULL DEFAULT 'published',
    ADD COLUMN IF NOT EXISTS flagged           boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS flag_reason       text,
    ADD COLUMN IF NOT EXISTS flagged_at        timestamptz,
    ADD COLUMN IF NOT EXISTS flagged_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS moderated_at      timestamptz,
    ADD COLUMN IF NOT EXISTS moderated_by      uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS moderation_reason text;

DO $$ BEGIN
    ALTER TABLE public.ratings ADD CONSTRAINT ratings_status_check CHECK (status IN ('published', 'hidden'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.ratings ADD CONSTRAINT ratings_vendor_reply_len CHECK (vendor_reply IS NULL OR char_length(vendor_reply) <= 1000);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
    ALTER TABLE public.ratings ADD CONSTRAINT ratings_flag_reason_len CHECK (flag_reason IS NULL OR char_length(flag_reason) <= 500);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Rattacher les avis existants à leur vendeur (toutes ces commandes n'ont qu'un vendeur)
UPDATE public.ratings r
SET seller_id = (o.items -> 0 ->> 'seller_id')::uuid
FROM public.orders o
WHERE o.id = r.order_id
  AND r.seller_id IS NULL
  AND o.items -> 0 ->> 'seller_id' IS NOT NULL;

-- Un avis par commande ET par vendeur (au lieu d'un seul par commande)
DO $$
DECLARE c text;
BEGIN
    SELECT con.conname INTO c
    FROM pg_constraint con
    WHERE con.conrelid = 'public.ratings'::regclass
      AND con.contype = 'u'
      AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                              WHERE attrelid = 'public.ratings'::regclass AND attname = 'order_id')]::smallint[];
    IF c IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.ratings DROP CONSTRAINT %I', c);
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS ratings_order_seller_uniq
    ON public.ratings (order_id, seller_id) NULLS NOT DISTINCT;
CREATE INDEX IF NOT EXISTS ratings_seller_idx  ON public.ratings (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ratings_flagged_idx ON public.ratings (flagged_at DESC) WHERE flagged;

-- Sécurité : plus aucune écriture directe par les clients (le serveur vérifie tout)
DROP POLICY IF EXISTS "Users can insert own ratings" ON public.ratings;
-- Le vendeur peut lire les avis qui le concernent (lecture seule)
DROP POLICY IF EXISTS "Sellers can view their ratings" ON public.ratings;
CREATE POLICY "Sellers can view their ratings" ON public.ratings
    FOR SELECT USING (auth.uid() = seller_id);

-- ─── 2. Demandes de rencontre (en personne ou en vidéo) ───────────────────
CREATE TABLE IF NOT EXISTS public.vendor_trust_requests (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at   timestamptz NOT NULL DEFAULT now(),
    seller_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    mode         text NOT NULL CHECK (mode IN ('in_person', 'video')),
    status       text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'scheduled', 'approved', 'refused', 'cancelled')),
    vendor_note  text CHECK (vendor_note IS NULL OR char_length(vendor_note) <= 500),
    scheduled_at timestamptz,
    admin_note   text CHECK (admin_note IS NULL OR char_length(admin_note) <= 1000),
    handled_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    handled_at   timestamptz
);
-- Une seule demande ouverte à la fois par vendeur
CREATE UNIQUE INDEX IF NOT EXISTS vendor_trust_requests_open_uniq
    ON public.vendor_trust_requests (seller_id) WHERE status IN ('pending', 'scheduled');
CREATE INDEX IF NOT EXISTS vendor_trust_requests_status_idx
    ON public.vendor_trust_requests (status, created_at DESC);
ALTER TABLE public.vendor_trust_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Sellers view own trust requests" ON public.vendor_trust_requests;
CREATE POLICY "Sellers view own trust requests" ON public.vendor_trust_requests
    FOR SELECT USING (auth.uid() = seller_id);
-- Pas de politique d'écriture : création / traitement uniquement côté serveur.

-- ─── 3. Badges attribués par l'admin (« Rencontré par Mayombe ») ──────────
CREATE TABLE IF NOT EXISTS public.vendor_trust_badges (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    badge         text NOT NULL CHECK (badge IN ('met')),
    method        text CHECK (method IN ('in_person', 'video')),
    request_id    uuid REFERENCES public.vendor_trust_requests(id) ON DELETE SET NULL,
    granted_at    timestamptz NOT NULL DEFAULT now(),
    granted_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    note          text CHECK (note IS NULL OR char_length(note) <= 1000),
    revoked_at    timestamptz,
    revoked_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    revoke_reason text CHECK (revoke_reason IS NULL OR char_length(revoke_reason) <= 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS vendor_trust_badges_active_uniq
    ON public.vendor_trust_badges (seller_id, badge) WHERE revoked_at IS NULL;
ALTER TABLE public.vendor_trust_badges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Sellers view own trust badges" ON public.vendor_trust_badges;
CREATE POLICY "Sellers view own trust badges" ON public.vendor_trust_badges
    FOR SELECT USING (auth.uid() = seller_id);
-- Lecture publique via get_vendor_trust_stats (sans les notes internes).

-- ─── 4. Journal des actions admin (badges, demandes, modération d'avis) ───
CREATE TABLE IF NOT EXISTS public.trust_audit_log (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at  timestamptz NOT NULL DEFAULT now(),
    actor_id    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    action      text NOT NULL,
    seller_id   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    target_type text NOT NULL,
    target_id   uuid,
    reason      text,
    details     jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS trust_audit_log_created_idx ON public.trust_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS trust_audit_log_seller_idx  ON public.trust_audit_log (seller_id, created_at DESC);
ALTER TABLE public.trust_audit_log ENABLE ROW LEVEL SECURITY;
-- Pas de politique : lecture / écriture uniquement côté serveur (service_role).

-- ─── 5. Statistiques de confiance (publiques, calculées à la volée) ───────
-- Vente réussie = commande produit au statut « delivered » contenant au moins
-- un article du vendeur, hors commandes passées par le vendeur lui-même.
-- Calculé à chaque lecture : une annulation retire la vente, rien ne compte 2 fois.
CREATE OR REPLACE FUNCTION public.get_vendor_trust_stats(p_seller_ids uuid[])
RETURNS TABLE (
    seller_id       uuid,
    completed_sales integer,
    review_count    integer,
    average_rating  numeric,
    met_badge       boolean,
    met_method      text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH ids AS (
        SELECT DISTINCT unnest(p_seller_ids[1:200]) AS sid
    ),
    sales AS (
        SELECT ids.sid, count(DISTINCT o.id)::int AS n
        FROM ids
        JOIN public.orders o
          ON o.status = 'delivered'
         AND COALESCE(o.order_type, 'product') = 'product'
         AND (o.user_id IS NULL OR o.user_id <> ids.sid)
         AND o.items @> jsonb_build_array(jsonb_build_object('seller_id', ids.sid::text))
        GROUP BY ids.sid
    ),
    revs AS (
        SELECT ids.sid,
               count(r.id)::int AS n,
               round(avg(r.vendor_rating)::numeric, 2) AS avg_rating
        FROM ids
        JOIN public.ratings r
          ON r.seller_id = ids.sid
         AND r.status = 'published'
         AND r.vendor_rating IS NOT NULL
         AND (r.user_id IS NULL OR r.user_id <> ids.sid)
        GROUP BY ids.sid
    ),
    met AS (
        SELECT DISTINCT ON (b.seller_id) b.seller_id AS sid, b.method
        FROM public.vendor_trust_badges b
        JOIN ids ON ids.sid = b.seller_id
        WHERE b.badge = 'met' AND b.revoked_at IS NULL
        ORDER BY b.seller_id, b.granted_at DESC
    )
    SELECT ids.sid,
           COALESCE(sales.n, 0),
           COALESCE(revs.n, 0),
           COALESCE(revs.avg_rating, 0),
           met.sid IS NOT NULL,
           met.method
    FROM ids
    LEFT JOIN sales ON sales.sid = ids.sid
    LEFT JOIN revs  ON revs.sid  = ids.sid
    LEFT JOIN met   ON met.sid   = ids.sid;
$$;
REVOKE ALL ON FUNCTION public.get_vendor_trust_stats(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_vendor_trust_stats(uuid[]) TO anon, authenticated, service_role;

-- ─── 6. Avis publics d'une boutique (masqués et auto-avis exclus) ─────────
DROP FUNCTION IF EXISTS public.get_seller_reviews(uuid);
CREATE FUNCTION public.get_seller_reviews(p_seller_id uuid)
RETURNS TABLE (
    id              uuid,
    rating          integer,
    comment         text,
    user_name       text,
    created_at      timestamptz,
    user_avatar     text,
    vendor_tags     text[],
    product_name    text,
    delivery_rating integer,
    vendor_reply    text,
    vendor_reply_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT r.id,
           r.vendor_rating,
           NULLIF(r.comment, ''),
           -- Prénom + initiale du nom seulement (vie privée)
           COALESCE(
               NULLIF(trim(split_part(COALESCE(p.full_name, o.customer_name, ''), ' ', 1)
                   || CASE WHEN split_part(COALESCE(p.full_name, o.customer_name, ''), ' ', 2) <> ''
                           THEN ' ' || upper(left(split_part(COALESCE(p.full_name, o.customer_name, ''), ' ', 2), 1)) || '.'
                           ELSE '' END), ''),
               'Client'
           ),
           r.created_at,
           p.avatar_url,
           r.vendor_tags,
           (SELECT it ->> 'name'
              FROM jsonb_array_elements(o.items) it
             WHERE it ->> 'seller_id' = p_seller_id::text
             LIMIT 1),
           r.delivery_rating,
           r.vendor_reply,
           r.vendor_reply_at
    FROM public.ratings r
    JOIN public.orders o ON o.id = r.order_id
    LEFT JOIN public.profiles p ON p.id = r.user_id
    WHERE r.seller_id = p_seller_id
      AND r.status = 'published'
      AND r.vendor_rating IS NOT NULL
      AND (r.user_id IS NULL OR r.user_id <> p_seller_id)
    ORDER BY r.created_at DESC
    LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.get_seller_reviews(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_seller_reviews(uuid) TO anon, authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- ═══ VÉRIFICATIONS (m'envoyer le résultat) ═════════════════════════════════
-- 1) Avis rattachés : doit afficher 0 dans « sans_vendeur »
SELECT count(*) AS avis, count(*) FILTER (WHERE seller_id IS NULL) AS sans_vendeur FROM public.ratings;
-- 2) Règles de sécurité restantes sur les avis (il ne doit plus y avoir de règle INSERT)
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ratings' ORDER BY cmd;
-- 3) Nouvelles tables
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_name IN ('vendor_trust_requests', 'vendor_trust_badges', 'trust_audit_log');
