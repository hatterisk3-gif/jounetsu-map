-- ============================================================================
-- 情熱MAP Migration 0010: メンバー別 Google OAuth トークン保存テーブル（サーバー専用）
--   Googleフォトの自動ログイン（アカウント紐づけ）用に、暗号化した refresh_token /
--   access_token を保持する。クライアント（anon / authenticated）からは参照・変更不可。
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.org_member_google_tokens (
  member_id UUID PRIMARY KEY REFERENCES public.org_members(id) ON DELETE CASCADE,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  google_email TEXT NOT NULL DEFAULT '',
  google_sub TEXT,
  scope TEXT NOT NULL DEFAULT '',
  refresh_token_enc TEXT NOT NULL,
  refresh_token_iv TEXT NOT NULL,
  access_token_enc TEXT,
  access_token_iv TEXT,
  access_token_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_org_member_google_tokens_org
  ON public.org_member_google_tokens (org_id);

DROP TRIGGER IF EXISTS trg_org_member_google_tokens_updated_at ON public.org_member_google_tokens;
CREATE TRIGGER trg_org_member_google_tokens_updated_at
  BEFORE UPDATE ON public.org_member_google_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RLS 有効化（ポリシーなし = service_role / Edge Function のみ読み書き可能）
ALTER TABLE public.org_member_google_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.org_member_google_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.org_member_google_tokens TO service_role;
