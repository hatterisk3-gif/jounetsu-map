-- ============================================================================
-- 情熱MAP Migration 0018: Find Hub 位置履歴でカスタムカテゴリ（cat_...）を許可
-- アプリ（fhNormAssetType_）と find-hub-sync（normalizeAssetType）が保存する形式に合わせる
-- ============================================================================

BEGIN;

ALTER TABLE public.find_hub_location_history
  DROP CONSTRAINT IF EXISTS find_hub_location_history_asset_type_check;

ALTER TABLE public.find_hub_location_history
  ADD CONSTRAINT find_hub_location_history_asset_type_check CHECK (
    asset_type IN ('vehicle', 'machine', 'tool', 'material', 'unlinked')
    OR asset_type ~ '^cat_[a-z0-9_-]{1,32}$'
  );

COMMIT;
