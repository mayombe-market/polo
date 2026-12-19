-- ════════════════════════════════════════════════════════════════════
-- Traqueur de partages (qui partage Mayombe Market, et combien de visites ça apporte)
-- À appliquer une fois dans Supabase → SQL Editor. Ne touche à aucune table existante.
-- Lecture / écriture uniquement côté serveur (service_role) : aucune politique publique.
-- ════════════════════════════════════════════════════════════════════

-- Un code de partage par personne (client connecté, ou destinataire d'un e-mail)
CREATE TABLE IF NOT EXISTS public.share_refs (
    code        text PRIMARY KEY,
    label       text,
    email       text,
    user_id     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Chaque clic sur « Partager » et chaque visite arrivée par un lien partagé
CREATE TABLE IF NOT EXISTS public.share_events (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code        text REFERENCES public.share_refs(code) ON DELETE CASCADE,
    event       text NOT NULL CHECK (event IN ('share_click', 'visit')),
    channel     text,
    page        text,
    session_id  text,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS share_events_code_date_idx ON public.share_events (code, created_at DESC);
CREATE INDEX IF NOT EXISTS share_events_date_idx ON public.share_events (created_at DESC);
-- Une même personne qui rouvre le lien ne compte qu'une fois
CREATE UNIQUE INDEX IF NOT EXISTS share_events_visit_once
    ON public.share_events (code, session_id)
    WHERE event = 'visit' AND session_id IS NOT NULL;

ALTER TABLE public.share_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.share_events ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
