-- ═══════════════════════════════════════════════════════════════════════════
-- Livraison gérée par le vendeur — étape 1
-- À exécuter dans Supabase : SQL Editor → New query → Run
--
-- Ajoute uniquement des colonnes (aucune suppression, aucune donnée modifiée).
-- Peut être relancé sans risque (IF NOT EXISTS).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Réglages de livraison du vendeur ─────────────────────────────────────────
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS delivery_option        text,
    ADD COLUMN IF NOT EXISTS delivery_base_fee      integer,
    ADD COLUMN IF NOT EXISTS delivery_fee_per_km    integer,
    ADD COLUMN IF NOT EXISTS delivers_intercity     boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS intercity_delivery_fee integer;

-- free = livraison gratuite · per_km = base + prix au km · none = retrait uniquement
-- NULL = pas encore configuré (frais « à convenir » avec le vendeur)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_delivery_option_check') THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_delivery_option_check
            CHECK (delivery_option IS NULL OR delivery_option IN ('free', 'per_km', 'none'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_delivery_fees_check') THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_delivery_fees_check
            CHECK (
                (delivery_base_fee      IS NULL OR delivery_base_fee      BETWEEN 0 AND 50000) AND
                (delivery_fee_per_km    IS NULL OR delivery_fee_per_km    BETWEEN 0 AND 10000) AND
                (intercity_delivery_fee IS NULL OR intercity_delivery_fee BETWEEN 0 AND 100000)
            );
    END IF;
END $$;

-- ── Détail des frais par vendeur sur chaque commande (utilisé à l'étape 2) ───
ALTER TABLE public.orders
    ADD COLUMN IF NOT EXISTS delivery_breakdown    jsonb,
    ADD COLUMN IF NOT EXISTS delivery_fee_to_agree boolean NOT NULL DEFAULT false;

-- Recharger le cache de l'API pour que les nouvelles colonnes soient visibles tout de suite
NOTIFY pgrst, 'reload schema';
