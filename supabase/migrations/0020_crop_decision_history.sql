-- ============================================================================
-- 情熱MAP Migration 0020: AI自動判定履歴テーブル（Gemini Decision 2）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.crop_decision_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  judged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  judged_date DATE NOT NULL,
  photo_url TEXT NOT NULL DEFAULT '',
  photo_r2_key TEXT NOT NULL DEFAULT '',
  photo_asset_id UUID REFERENCES public.media_assets(id) ON DELETE SET NULL,
  field_id UUID REFERENCES public.fields(id) ON DELETE SET NULL,
  field_name TEXT NOT NULL DEFAULT '',
  crop_name TEXT NOT NULL DEFAULT '',
  grade TEXT NOT NULL DEFAULT '',
  growth_score NUMERIC(4, 2),
  has_pest_or_disease BOOLEAN,
  is_harvest_ready BOOLEAN,
  is_packaging_ok BOOLEAN,
  overall_confidence NUMERIC(5, 4),
  model TEXT NOT NULL DEFAULT 'gemini-decision-2',
  memo TEXT NOT NULL DEFAULT '',
  judged_by TEXT NOT NULL DEFAULT '',
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  usage JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 組織別・判定日時降順の一覧取得用
CREATE INDEX IF NOT EXISTS idx_crop_decision_history_org_judged_at
  ON public.crop_decision_history (org_id, judged_at DESC);

-- 組織別・日付フィルタ用
CREATE INDEX IF NOT EXISTS idx_crop_decision_history_org_date
  ON public.crop_decision_history (org_id, judged_date DESC);

-- 作物名フィルタ用（空文字を除外した部分インデックス）
CREATE INDEX IF NOT EXISTS idx_crop_decision_history_org_crop
  ON public.crop_decision_history (org_id, crop_name)
  WHERE crop_name <> '';

-- RLS ＆ 権限（0005/0006/0013/0015/0016 準拠）
ALTER TABLE public.crop_decision_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crop_decision_history_tenant_all ON public.crop_decision_history;
CREATE POLICY crop_decision_history_tenant_all
  ON public.crop_decision_history
  FOR ALL TO authenticated
  USING ((SELECT public.is_org_member(org_id)))
  WITH CHECK ((SELECT public.is_org_member(org_id)));

REVOKE ALL ON TABLE public.crop_decision_history FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.crop_decision_history TO authenticated;
GRANT ALL ON TABLE public.crop_decision_history TO service_role;
