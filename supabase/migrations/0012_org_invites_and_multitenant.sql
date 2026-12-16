-- ============================================================================
-- 情熱MAP Migration 0012: 農園招待コード (org_invites) & マルチテナント横断ログイン対応
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. org_invites（農園別スタッフ招待コード・リンク）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.org_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'worker' CHECK (role IN ('owner', 'admin', 'worker')),
  default_location TEXT NOT NULL DEFAULT '',
  default_department TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.org_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_invites_org_active
  ON public.org_invites (org_id, created_at DESC)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_org_invites_updated_at ON public.org_invites;
CREATE TRIGGER trg_org_invites_updated_at
  BEFORE UPDATE ON public.org_invites
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.org_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_invites_admin_all ON public.org_invites;
CREATE POLICY org_invites_admin_all ON public.org_invites
  FOR ALL TO authenticated
  USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

REVOKE ALL ON TABLE public.org_invites FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.org_invites TO authenticated;
GRANT ALL ON TABLE public.org_invites TO service_role;

-- ----------------------------------------------------------------------------
-- 2. org_members 横断ログイン検索用パーシャルインデックス
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_org_members_google_uid_global
  ON public.org_members (google_uid)
  WHERE google_uid IS NOT NULL AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_org_members_line_uid_global
  ON public.org_members (line_uid)
  WHERE line_uid IS NOT NULL AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_org_members_email_lower_global
  ON public.org_members (lower(email))
  WHERE email IS NOT NULL AND is_active = true;

-- ----------------------------------------------------------------------------
-- 3. 招待コード原子的消費 RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consume_org_invite(p_code TEXT)
RETURNS SETOF public.org_invites
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.org_invites
  SET used_count = used_count + 1
  WHERE code = btrim(p_code)
    AND is_active = true
    AND (expires_at IS NULL OR expires_at > now())
    AND (max_uses IS NULL OR used_count < max_uses)
  RETURNING *;
$$;

REVOKE ALL ON FUNCTION public.consume_org_invite(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_org_invite(TEXT) TO service_role;
