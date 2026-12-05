-- ═══════════════════════════════════════════════════════════════════════════
-- admin_delete_vendor_cascade — v3 (2026-12-05)
-- À exécuter dans Supabase : SQL Editor → New query → Run
--
-- Supprime toutes les données liées à un vendeur dans le bon ordre
-- (respecte les contraintes FK) avant la suppression du compte auth.
-- Appelée par l'action adminDeleteVendor côté serveur.
--
-- v3 :
--   • noms de colonnes corrigés (vendor_ad_campaigns.seller_id, reviews/ratings.user_id,
--     seller_follows.follower_id, disputes.seller_id ; bank_transfers n'a pas de user_id)
--   • tables ajoutées : favorites, analytics_events, behavior_events, messages.sender_id
--   • REFUS si le vendeur a un historique de commandes / paiements : l'historique des
--     commandes ne doit jamais être perdu → utiliser « Suspendre » ou « Rétrograder ».
-- Tout se fait dans une seule transaction : en cas d'erreur, rien n'est supprimé.
-- ═══════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.admin_delete_vendor_cascade(p_vendor_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_sales     INT;
    v_purchases INT;
    v_money     INT;
BEGIN
    -- ── 0. Garde-fou : ne jamais effacer un historique de commandes ──────────
    SELECT count(*) INTO v_sales FROM public.orders
        WHERE seller_id = p_vendor_id
           OR items @> jsonb_build_array(jsonb_build_object('seller_id', p_vendor_id::text));

    SELECT count(*) INTO v_purchases FROM public.orders
        WHERE user_id = p_vendor_id
          AND status NOT IN ('pending', 'rejected', 'cancelled');

    SELECT (SELECT count(*) FROM public.commissions WHERE seller_id = p_vendor_id)
         + (SELECT count(*) FROM public.subscription_payments WHERE seller_id = p_vendor_id)
      INTO v_money;

    IF v_sales > 0 OR v_purchases > 0 OR v_money > 0 THEN
        RAISE EXCEPTION 'HISTORIQUE: % vente(s), % achat(s), % paiement(s) enregistrés', v_sales, v_purchases, v_money
            USING ERRCODE = 'P0001';
    END IF;

    -- ── 1. Messagerie ────────────────────────────────────────────────────────
    DELETE FROM public.messages
        WHERE sender_id = p_vendor_id
           OR conversation_id IN (
                SELECT id FROM public.conversations
                WHERE seller_id = p_vendor_id
                   OR buyer_id  = p_vendor_id
                   OR product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id)
           );
    DELETE FROM public.conversations
        WHERE seller_id = p_vendor_id
           OR buyer_id  = p_vendor_id
           OR product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);

    -- ── 2. Tout ce qui pointe vers ses produits ──────────────────────────────
    DELETE FROM public.favorites             WHERE product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);
    DELETE FROM public.reviews               WHERE product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);
    DELETE FROM public.negotiations          WHERE product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);
    DELETE FROM public.hotel_review_requests WHERE hotel_id = p_vendor_id
                                                OR product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);
    DELETE FROM public.analytics_events      WHERE shop_id = p_vendor_id
                                                OR product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);
    UPDATE public.behavior_events SET product_id = NULL
        WHERE product_id IN (SELECT id FROM public.products WHERE seller_id = p_vendor_id);

    -- ── 3. Produits ──────────────────────────────────────────────────────────
    DELETE FROM public.products WHERE seller_id = p_vendor_id;

    -- ── 4. Données vendeur ───────────────────────────────────────────────────
    DELETE FROM public.vendor_verifications WHERE vendor_id = p_vendor_id;
    DELETE FROM public.seller_follows       WHERE seller_id = p_vendor_id OR follower_id = p_vendor_id;
    DELETE FROM public.vendor_ad_campaigns  WHERE seller_id = p_vendor_id;
    DELETE FROM public.disputes             WHERE seller_id = p_vendor_id OR user_id = p_vendor_id;

    -- ── 5. Son activité en tant qu'acheteur ──────────────────────────────────
    DELETE FROM public.reviews      WHERE user_id  = p_vendor_id;
    DELETE FROM public.ratings      WHERE user_id  = p_vendor_id;
    DELETE FROM public.negotiations WHERE seller_id = p_vendor_id OR buyer_id = p_vendor_id;
    DELETE FROM public.favorites    WHERE user_id  = p_vendor_id;
    DELETE FROM public.cart         WHERE user_id  = p_vendor_id;
    -- Commandes jamais abouties : on les garde, sans lien vers le compte
    UPDATE public.orders SET user_id = NULL
        WHERE user_id = p_vendor_id
          AND status IN ('pending', 'rejected', 'cancelled');

    -- ── 6. Notifications, fidélité, statistiques ─────────────────────────────
    DELETE FROM public.notifications        WHERE user_id = p_vendor_id;
    DELETE FROM public.push_subscriptions   WHERE user_id = p_vendor_id;
    DELETE FROM public.loyalty_transactions WHERE user_id = p_vendor_id;
    DELETE FROM public.loyalty_accounts     WHERE user_id = p_vendor_id;
    UPDATE public.behavior_events SET user_id = NULL WHERE user_id = p_vendor_id;
    UPDATE public.behavior_events SET shop_id = NULL WHERE shop_id = p_vendor_id;

    -- ── 7. Profil (en dernier ; journaux d'e-mails supprimés en cascade) ─────
    DELETE FROM public.profiles WHERE id = p_vendor_id;

    -- La suppression auth.users est faite côté serveur après cet appel.
END;
$$;

-- Permissions : service_role uniquement (jamais exposé aux utilisateurs)
REVOKE ALL ON FUNCTION public.admin_delete_vendor_cascade(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_vendor_cascade(UUID) TO service_role;
