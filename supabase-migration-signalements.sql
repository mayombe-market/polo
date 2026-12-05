-- ═══════════════════════════════════════════════════════════════════════════
-- Signalements / avis des visiteurs (« Signaler un problème »)
-- À exécuter dans Supabase : SQL Editor → New query → Run
--
-- Crée UNE nouvelle table. Aucune donnée existante modifiée ni supprimée.
-- Accès : uniquement côté serveur (service_role). RLS activée sans politique :
-- aucun visiteur ne peut lire les messages des autres. Relançable sans risque.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.site_reports (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at  timestamptz NOT NULL DEFAULT now(),
    kind        text NOT NULL CHECK (kind IN ('site', 'produit', 'suggestion', 'autre')),
    message     text NOT NULL CHECK (char_length(message) BETWEEN 3 AND 2000),
    contact     text CHECK (contact IS NULL OR char_length(contact) <= 120),
    page_url    text CHECK (page_url IS NULL OR char_length(page_url) <= 500),
    product_id  uuid REFERENCES public.products(id) ON DELETE SET NULL,
    user_id     uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    ip_hash     text,
    user_agent  text CHECK (user_agent IS NULL OR char_length(user_agent) <= 300),
    status      text NOT NULL DEFAULT 'nouveau' CHECK (status IN ('nouveau', 'traite')),
    handled_at  timestamptz,
    handled_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS site_reports_created_idx ON public.site_reports (created_at DESC);
CREATE INDEX IF NOT EXISTS site_reports_ip_idx      ON public.site_reports (ip_hash, created_at DESC);

ALTER TABLE public.site_reports ENABLE ROW LEVEL SECURITY;
-- Pas de politique : seuls les appels serveur (service_role) lisent / écrivent.

NOTIFY pgrst, 'reload schema';
