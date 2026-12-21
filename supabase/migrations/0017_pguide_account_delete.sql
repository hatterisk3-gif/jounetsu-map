-- 情熱ガイド: 本人によるアカウント無効化（Play のアカウント削除要件）
CREATE OR REPLACE FUNCTION public.deactivate_own_account()
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  updated_count integer := 0;
BEGIN
  IF uid IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'ログインが必要です');
  END IF;

  UPDATE public.org_members
     SET is_active = false,
         updated_at = now()
   WHERE auth_user_id = uid
     AND is_active = true;

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count < 1 THEN
    RETURN json_build_object('success', false, 'message', 'アカウントが見つかりません');
  END IF;

  RETURN json_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.deactivate_own_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.deactivate_own_account() TO authenticated;
