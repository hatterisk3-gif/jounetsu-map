-- ============================================================================
-- 情熱MAP Migration 0011: 多言語設定 (user_preferences) & 組織共有翻訳キャッシュ (translation_cache)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. user_preferences（ユーザー別言語設定・AI翻訳設定）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  preferred_lang TEXT NOT NULL DEFAULT 'ja'
    CHECK (preferred_lang IN ('ja', 'en', 'vi', 'id', 'zh', 'ne', 'my', 'tl')),
  ai_translate_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_preferences_own_all ON public.user_preferences;
CREATE POLICY user_preferences_own_all ON public.user_preferences
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = auth_user_id)
  WITH CHECK ((SELECT auth.uid()) = auth_user_id);

REVOKE ALL ON TABLE public.user_preferences FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_preferences TO authenticated;
GRANT ALL ON TABLE public.user_preferences TO service_role;

-- ----------------------------------------------------------------------------
-- 2. translation_cache（組織共有 AI 翻訳キャッシュ）
--    クライアントからは SELECT のみ許可し、書込は Edge Function (service_role) 経由のみ
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.translation_cache (
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  target_lang TEXT NOT NULL
    CHECK (target_lang IN ('en', 'vi', 'id', 'zh', 'ne', 'my', 'tl')),
  source_hash TEXT NOT NULL,
  source_text TEXT NOT NULL,
  translated_text TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, target_lang, source_hash)
);

CREATE INDEX IF NOT EXISTS idx_translation_cache_org_lang_updated
  ON public.translation_cache (org_id, target_lang, updated_at DESC);

DROP TRIGGER IF EXISTS trg_translation_cache_updated_at ON public.translation_cache;
CREATE TRIGGER trg_translation_cache_updated_at
  BEFORE UPDATE ON public.translation_cache
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.translation_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS translation_cache_select ON public.translation_cache;
CREATE POLICY translation_cache_select ON public.translation_cache
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

REVOKE ALL ON TABLE public.translation_cache FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.translation_cache TO authenticated;
GRANT ALL ON TABLE public.translation_cache TO service_role;
