-- ============================================================================
-- 情熱MAP Migration 0009: 開発者 (developer) ロール追加と is_org_admin 拡張
-- ============================================================================

ALTER TABLE public.org_members
  DROP CONSTRAINT IF EXISTS org_members_role_check;

ALTER TABLE public.org_members
  ADD CONSTRAINT org_members_role_check
  CHECK (role IN ('developer', 'owner', 'admin', 'worker'));

CREATE OR REPLACE FUNCTION public.is_org_admin(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.org_members m
    WHERE m.org_id = target_org_id
      AND m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.role IN ('developer', 'owner', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_org_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_org_admin(UUID) TO authenticated, service_role;
