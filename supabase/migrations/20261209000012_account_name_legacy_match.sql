-- The name of an account also comes from the one legacy player waiting for its verified email.
-- Registration never asks such a person for a name (their earlier player has one, and is linked when they register),
-- but saving the roll number before that link needed a name from somewhere else, so an account without a sign-up name
-- was told "Add your name to your profile first" and could not go on. account_name now takes, in order: the linked
-- player, the one unlinked player whose match key is the account's verified email, the sign-up real name, the sign-in
-- provider's name, the nickname. Replaces the function only; no data changes.

CREATE OR REPLACE FUNCTION public.account_name(p_user uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT regexp_replace(btrim(COALESCE(
    (SELECT NULLIF(btrim(concat_ws(' ', p.first_name, p.last_name)), '') FROM public.players p WHERE p.user_id = p_user LIMIT 1),
    (SELECT CASE WHEN count(DISTINCT p.id) = 1 THEN NULLIF(btrim(concat_ws(' ', min(p.first_name), min(p.last_name))), '') END
       FROM public.player_link_keys k
       JOIN public.players p ON p.id = k.player_id AND p.user_id IS NULL
       JOIN auth.users a ON lower(btrim(a.email::text)) = k.email AND a.email_confirmed_at IS NOT NULL
       WHERE a.id = p_user),
    (SELECT NULLIF(btrim(u.real_name), '') FROM public.user_profiles u WHERE u.id = p_user),
    (SELECT NULLIF(btrim(COALESCE(a.raw_user_meta_data ->> 'full_name', a.raw_user_meta_data ->> 'name')), '') FROM auth.users a WHERE a.id = p_user),
    (SELECT NULLIF(btrim(u.nickname), '') FROM public.user_profiles u WHERE u.id = p_user),
    '')), '\s+', ' ', 'g');
$$;
REVOKE ALL ON FUNCTION public.account_name(uuid) FROM PUBLIC, anon, authenticated;
