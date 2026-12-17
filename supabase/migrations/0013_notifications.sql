-- ============================================================================
-- 情熱MAP Migration 0013: 通知サブスクリプション & 配信履歴
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. push_subscriptions（Web Push 購読端末）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.org_members(id) ON DELETE CASCADE,
  auth_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth_secret TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (org_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_org_member
  ON public.push_subscriptions (org_id, member_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_auth_user
  ON public.push_subscriptions (auth_user_id)
  WHERE is_active = true;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS push_subscriptions_select ON public.push_subscriptions;
CREATE POLICY push_subscriptions_select ON public.push_subscriptions
  FOR SELECT TO authenticated
  USING (
    public.is_org_member(org_id)
    AND (auth_user_id = auth.uid() OR public.is_org_admin(org_id))
  );

DROP POLICY IF EXISTS push_subscriptions_insert ON public.push_subscriptions;
CREATE POLICY push_subscriptions_insert ON public.push_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_org_member(org_id)
    AND auth_user_id = auth.uid()
  );

DROP POLICY IF EXISTS push_subscriptions_update ON public.push_subscriptions;
CREATE POLICY push_subscriptions_update ON public.push_subscriptions
  FOR UPDATE TO authenticated
  USING (
    public.is_org_member(org_id)
    AND auth_user_id = auth.uid()
  )
  WITH CHECK (
    public.is_org_member(org_id)
    AND auth_user_id = auth.uid()
  );

DROP POLICY IF EXISTS push_subscriptions_delete ON public.push_subscriptions;
CREATE POLICY push_subscriptions_delete ON public.push_subscriptions
  FOR DELETE TO authenticated
  USING (
    public.is_org_member(org_id)
    AND (auth_user_id = auth.uid() OR public.is_org_admin(org_id))
  );

REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

-- ----------------------------------------------------------------------------
-- 2. notification_deliveries（通知配信履歴・重複送信防止）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  rule_key TEXT NOT NULL,
  target_date DATE NOT NULL,
  slot_key TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL CHECK (channel IN ('in_app', 'email', 'web_push', 'line', 'webhook')),
  recipient_member_id UUID REFERENCES public.org_members(id) ON DELETE SET NULL,
  recipient_target TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed', 'skipped')),
  error_message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_org_created
  ON public.notification_deliveries (org_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_deliveries_dedup
  ON public.notification_deliveries (org_id, rule_key, target_date, slot_key, channel, recipient_target)
  WHERE slot_key <> '' AND slot_key NOT LIKE 'manual_%' AND status = 'sent';

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notification_deliveries_select ON public.notification_deliveries;
CREATE POLICY notification_deliveries_select ON public.notification_deliveries
  FOR SELECT TO authenticated
  USING (public.is_org_member(org_id));

REVOKE ALL ON TABLE public.notification_deliveries FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.notification_deliveries TO authenticated;
GRANT ALL ON TABLE public.notification_deliveries TO service_role;
