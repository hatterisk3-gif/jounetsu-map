-- ============================================================================
-- 情熱MAP Migration 0016: Find Hub トラッカー位置履歴テーブル（無期限保持）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.find_hub_location_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  tracker_id TEXT NOT NULL,
  find_device_id TEXT NOT NULL DEFAULT '',
  tracker_name TEXT NOT NULL DEFAULT '',
  asset_type TEXT NOT NULL DEFAULT 'unlinked' CHECK (asset_type IN ('vehicle', 'machine', 'tool', 'material', 'unlinked')),
  asset_id TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy NUMERIC(8, 1),
  battery SMALLINT CHECK (battery IS NULL OR (battery >= 0 AND battery <= 100)),
  semantic_location TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'webhook',
  recorded_at TIMESTAMPTZ NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 重複防止兼トラッカー別履歴検索用
CREATE UNIQUE INDEX IF NOT EXISTS idx_find_hub_loc_hist_org_tracker_rec
  ON public.find_hub_location_history (org_id, tracker_id, recorded_at DESC);

-- 組織全体の日付範囲検索用
CREATE INDEX IF NOT EXISTS idx_find_hub_loc_hist_org_rec
  ON public.find_hub_location_history (org_id, recorded_at DESC);

-- RLS ＆ 権限（0005/0006/0013/0015 準拠）
ALTER TABLE public.find_hub_location_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS find_hub_location_history_tenant_all ON public.find_hub_location_history;
CREATE POLICY find_hub_location_history_tenant_all
  ON public.find_hub_location_history
  FOR ALL TO authenticated
  USING ((SELECT public.is_org_member(org_id)))
  WITH CHECK ((SELECT public.is_org_member(org_id)));

REVOKE ALL ON TABLE public.find_hub_location_history FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.find_hub_location_history TO authenticated;
GRANT ALL ON TABLE public.find_hub_location_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.find_hub_location_history_id_seq TO authenticated, service_role;
