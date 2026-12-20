-- ============================================================================
-- 情熱MAP Migration 0015: 開発者 (developer) ロールのカンパニー横断対応
-- ============================================================================

-- 1. 開発者判定の高速化用パーシャルインデックス
CREATE INDEX IF NOT EXISTS idx_org_members_developer_auth
  ON public.org_members (auth_user_id)
  WHERE role = 'developer' AND is_active = true;

-- 2. グローバル開発者判定ヘルパー関数
CREATE OR REPLACE FUNCTION public.is_global_developer()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.org_members m
    JOIN public.organizations o
      ON o.id = m.org_id
     AND o.is_active = true
    WHERE m.auth_user_id = auth.uid()
      AND m.is_active = true
      AND m.role = 'developer'
  );
$$;

-- 3. is_org_member 拡張（開発者は全アクティブ組織のメンバー権限を持つ）
CREATE OR REPLACE FUNCTION public.is_org_member(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.org_members m
      WHERE m.org_id = target_org_id
        AND m.auth_user_id = auth.uid()
        AND m.is_active = true
    )
    OR (
      public.is_global_developer()
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = target_org_id
          AND o.is_active = true
      )
    )
  );
$$;

-- 4. is_org_admin 拡張（開発者は全アクティブ組織の管理者権限を持つ）
CREATE OR REPLACE FUNCTION public.is_org_admin(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.org_members m
      WHERE m.org_id = target_org_id
        AND m.auth_user_id = auth.uid()
        AND m.is_active = true
        AND m.role IN ('developer', 'owner', 'admin')
    )
    OR (
      public.is_global_developer()
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = target_org_id
          AND o.is_active = true
      )
    )
  );
$$;

-- 5. my_org_ids 拡張（開発者は全アクティブ組織IDを返す）
CREATE OR REPLACE FUNCTION public.my_org_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id
  FROM public.organizations o
  WHERE auth.uid() IS NOT NULL
    AND o.is_active = true
    AND (
      public.is_global_developer()
      OR EXISTS (
        SELECT 1
        FROM public.org_members m
        WHERE m.org_id = o.id
          AND m.auth_user_id = auth.uid()
          AND m.is_active = true
      )
    );
$$;

REVOKE ALL ON FUNCTION public.is_global_developer() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_org_member(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_org_admin(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.my_org_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_global_developer() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_org_member(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_org_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_org_ids() TO authenticated, service_role;

-- 6. 特権昇格防止トリガー（非開発者が REST 経由で developer ロールを付与・変更・削除できないようにする）
CREATE OR REPLACE FUNCTION public.guard_developer_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- SQL Editor / マイグレーション / service_role からの操作は許可
  IF coalesce(current_setting('request.jwt.claim.role', true), '') IN ('', 'service_role')
     AND auth.uid() IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'developer' AND NOT public.is_global_developer() THEN
      RAISE EXCEPTION 'Only developer can assign developer role'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.role = 'developer' OR OLD.role = 'developer')
       AND NOT public.is_global_developer() THEN
      RAISE EXCEPTION 'Only developer can modify developer role'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.role = 'developer' AND NOT public.is_global_developer() THEN
      RAISE EXCEPTION 'Only developer can delete developer member'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_org_members_guard_developer ON public.org_members;
CREATE TRIGGER trg_org_members_guard_developer
  BEFORE INSERT OR UPDATE OR DELETE ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION public.guard_developer_role_change();
