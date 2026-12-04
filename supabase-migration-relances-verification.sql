-- ═══════════════════════════════════════════════════════════════════════════
-- Relances e-mail « terminez votre vérification » — journal des envois
-- À exécuter dans Supabase : SQL Editor → New query → Run
--
-- Crée UNE nouvelle table (aucune donnée existante modifiée ni supprimée).
-- Peut être relancé sans risque (IF NOT EXISTS).
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.vendor_verification_reminders (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    email               text NOT NULL,
    reminder_number     integer NOT NULL DEFAULT 1,
    trigger             text NOT NULL DEFAULT 'auto' CHECK (trigger IN ('auto', 'manual')),
    status              text NOT NULL CHECK (status IN ('sent', 'failed')),
    provider            text NOT NULL DEFAULT 'brevo',
    provider_message_id text,
    error               text,
    sent_by             uuid,
    sent_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vendor_verification_reminders_vendor_idx
    ON public.vendor_verification_reminders (vendor_id, sent_at DESC);

-- Accès réservé au serveur (service_role) : aucune politique = aucun accès public
ALTER TABLE public.vendor_verification_reminders ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
