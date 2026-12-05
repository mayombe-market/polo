-- ═══════════════════════════════════════════════════════════════════════════
-- E-mails automatiques des publicités vendeurs (Brevo)
--   • ad_paid_admin       : alerte admin quand un vendeur a payé une pub
--   • ad_pending_reminder : rappel admin si une pub payée attend depuis plus de 24 h
--   • ad_approved         : e-mail au vendeur, pub acceptée (dates de diffusion)
--   • ad_rejected         : e-mail au vendeur, pub refusée (motif)
-- À exécuter dans Supabase : SQL Editor → New query → Run
-- Prérequis : supabase-migration-emails-vendeurs.sql (table vendor_email_log)
--
-- Aucune donnée modifiée ni supprimée : élargit la liste des types autorisés
-- et ajoute une colonne ref_id (identifiant de la campagne). Relançable sans risque.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.vendor_email_log DROP CONSTRAINT IF EXISTS vendor_email_log_kind_check;
ALTER TABLE public.vendor_email_log ADD CONSTRAINT vendor_email_log_kind_check CHECK (kind IN (
    'admin_new_vendor', 'first_product', 'weekly_vendor', 'weekly_admin',
    'ad_paid_admin', 'ad_pending_reminder', 'ad_approved', 'ad_rejected'
));

ALTER TABLE public.vendor_email_log ADD COLUMN IF NOT EXISTS ref_id text;

CREATE INDEX IF NOT EXISTS vendor_email_log_kind_ref_idx
    ON public.vendor_email_log (kind, ref_id, sent_at DESC);

NOTIFY pgrst, 'reload schema';
