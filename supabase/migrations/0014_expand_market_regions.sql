-- ============================================================================
-- 情熱MAP Migration 0014: 青果市場の対象地域を全国市場へ拡張 & 検索インデックス追加
-- ============================================================================

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.market_prices'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%market_region%'
  LOOP
    EXECUTE format('ALTER TABLE public.market_prices DROP CONSTRAINT IF EXISTS %I', rec.conname);
  END LOOP;
END
$$;

ALTER TABLE public.market_prices
  DROP CONSTRAINT IF EXISTS market_prices_region_format_chk;

ALTER TABLE public.market_prices
  ADD CONSTRAINT market_prices_region_format_chk
  CHECK (market_region ~ '^[a-z0-9_]{2,40}$');

CREATE INDEX IF NOT EXISTS idx_market_prices_region_market_date
  ON public.market_prices (market_region, market_name, price_date DESC);
