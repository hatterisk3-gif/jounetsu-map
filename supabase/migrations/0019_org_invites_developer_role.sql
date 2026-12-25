-- ============================================================================
-- 情熱MAP Migration 0019: org_invites の開発者 (developer) ロール許可と権限階層RLS
-- ============================================================================

-- 1. 招待コードに developer ロールを許可（発行・閲覧・削除は自分以下の権限に制限）
ALTER TABLE public.org_invites
  DROP CONSTRAINT IF EXISTS org_invites_role_check;

ALTER TABLE public.org_invites
  ADD CONSTRAINT org_invites_role_check
  CHECK (role IN ('developer', 'owner', 'admin', 'worker'));

-- 2. ロールランク算出ヘルパー関数
CREATE OR REPLACE FUNCTION public.role_rank(role_name TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE lower(btrim(coalesce(role_name, '')))
    WHEN 'developer' THEN 3
    WHEN 'owner' THEN 2
    WHEN 'admin' THEN 1
    WHEN 'worker' THEN 0
    ELSE 999
  END;
$$;

-- 3. 対象組織における呼び出しユーザーの最大権限ランク（該当なしは -1）
CREATE OR REPLACE FUNCTION public.my_org_role_rank(target_org_id UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN (SELECT auth.uid()) IS NULL THEN -1
    WHEN (SELECT public.is_global_developer())
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = target_org_id
          AND o.is_active = true
      ) THEN 3
    ELSE coalesce(
      (
        SELECT max(public.role_rank(m.role))
        FROM public.org_members m
        WHERE m.org_id = target_org_id
          AND m.auth_user_id = (SELECT auth.uid())
          AND m.is_active = true
      ),
      -1
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.role_rank(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_org_role_rank(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.role_rank(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_org_role_rank(UUID) TO authenticated, service_role;

-- 4. RLS ポリシー更新: 自分の権限より上の招待コードは閲覧・発行・変更・削除不可
DROP POLICY IF EXISTS org_invites_admin_all ON public.org_invites;
CREATE POLICY org_invites_admin_all ON public.org_invites
  FOR ALL TO authenticated
  USING (
    (SELECT public.is_org_admin(org_id))
    AND public.role_rank(role) <= (SELECT public.my_org_role_rank(org_id))
  )
  WITH CHECK (
    (SELECT public.is_org_admin(org_id))
    AND public.role_rank(role) <= (SELECT public.my_org_role_rank(org_id))
  );
