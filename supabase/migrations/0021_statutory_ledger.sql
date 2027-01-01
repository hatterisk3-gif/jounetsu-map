-- ============================================================================
-- 情熱MAP Migration 0021: 法定帳簿テーブル（収支記録・月別集計・Gemini Decision入力）
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.statutory_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  entry_type TEXT NOT NULL CHECK (entry_type IN ('income', 'expense')),
  category_key TEXT NOT NULL CHECK (category_key IN (
    'sales',
    'misc_income',
    'rent',
    'seeds',
    'fertilizer',
    'tools',
    'pesticide',
    'packing_freight',
    'materials',
    'repair',
    'workwear',
    'misc_expense',
    'utilities',
    'land_improvement',
    'labor',
    'depreciation'
  )),
  category_label TEXT NOT NULL DEFAULT '',
  amount BIGINT NOT NULL CHECK (amount >= 0),
  note TEXT NOT NULL DEFAULT '',
  input_method TEXT NOT NULL DEFAULT 'manual' CHECK (input_method IN ('manual', 'ai_decision')),
  ai_confidence NUMERIC(5, 4),
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_statutory_ledger_type_category CHECK (
    (entry_type = 'income' AND category_key IN ('sales', 'misc_income'))
    OR (entry_type = 'expense' AND category_key IN (
      'rent',
      'seeds',
      'fertilizer',
      'tools',
      'pesticide',
      'packing_freight',
      'materials',
      'repair',
      'workwear',
      'misc_expense',
      'utilities',
      'land_improvement',
      'labor',
      'depreciation'
    ))
  )
);

-- 組織別・日付降順（同一日は作成日時降順）の一覧取得用
CREATE INDEX IF NOT EXISTS idx_statutory_ledger_org_date
  ON public.statutory_ledger_entries (org_id, entry_date DESC, created_at DESC);

-- 組織別・区分／科目別の集計用
CREATE INDEX IF NOT EXISTS idx_statutory_ledger_org_type_cat
  ON public.statutory_ledger_entries (org_id, entry_type, category_key);

-- updated_at 自動更新トリガー
CREATE OR REPLACE FUNCTION public.set_statutory_ledger_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_statutory_ledger_entries_updated_at ON public.statutory_ledger_entries;
CREATE TRIGGER trg_statutory_ledger_entries_updated_at
  BEFORE UPDATE ON public.statutory_ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_statutory_ledger_updated_at();

-- RLS ＆ 権限（0005/0006/0015/0020 準拠）
ALTER TABLE public.statutory_ledger_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS statutory_ledger_entries_tenant_all ON public.statutory_ledger_entries;
CREATE POLICY statutory_ledger_entries_tenant_all
  ON public.statutory_ledger_entries
  FOR ALL TO authenticated
  USING ((SELECT public.is_org_member(org_id)))
  WITH CHECK ((SELECT public.is_org_member(org_id)));

REVOKE ALL ON TABLE public.statutory_ledger_entries FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.statutory_ledger_entries TO authenticated;
GRANT ALL ON TABLE public.statutory_ledger_entries TO service_role;
