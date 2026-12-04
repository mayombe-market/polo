-- ═══════════════════════════════════════════════════════════════════════════
-- E-mails automatiques vendeurs (Brevo) — journal des envois
--   • admin_new_vendor : alerte admin à chaque nouveau vendeur inscrit
--   • first_product    : « Publiez votre premier produit » (vendeur vérifié sans produit)
--   • weekly_vendor    : résumé du lundi envoyé à chaque vendeur actif
--   • weekly_admin     : résumé du lundi envoyé à l'admin
-- À exécuter dans Supabase : SQL Editor → New query → Run
--
-- Crée UNE nouvelle table (aucune donnée existante modifiée ni supprimée).
-- Peut être relancé sans risque (IF NOT EXISTS).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.vendor_email_log (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind                text NOT NULL CHECK (kind IN ('admin_new_vendor', 'first_product', 'weekly_vendor', 'weekly_admin')),
    vendor_id           uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
    email               text NOT NULL,
    period              text,
    trigger             text NOT NULL DEFAULT 'auto' CHECK (trigger IN ('auto', 'signup', 'preview')),
    status              text NOT NULL CHECK (status IN ('sent', 'failed')),
    provider            text NOT NULL DEFAULT 'brevo',
    provider_message_id text,
    error               text,
    sent_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vendor_email_log_kind_vendor_idx
    ON public.vendor_email_log (kind, vendor_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS vendor_email_log_sent_at_idx
    ON public.vendor_email_log (sent_at DESC);

-- Accès réservé au serveur (service_role) : aucune politique = aucun accès public
ALTER TABLE public.vendor_email_log ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
