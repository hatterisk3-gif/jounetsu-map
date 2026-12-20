import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDeveloperRole(role: string | null | undefined): boolean {
  const r = String(role || "").trim();
  return r.toLowerCase() === "developer" || r === "開発者";
}

export async function resolveTargetOrgMembership<
  T extends { org_id: string; role: string },
>(
  admin: SupabaseClient,
  memberships: T[],
  requestedOrgId?: string | null,
): Promise<T | null> {
  if (!Array.isArray(memberships) || memberships.length === 0) return null;

  const target = String(requestedOrgId || "").trim();
  if (!target) {
    return memberships.find((m) => isDeveloperRole(m.role)) || memberships[0] || null;
  }

  const direct = memberships.find((m) => m.org_id === target);
  if (direct) return direct;

  if (!UUID_RE.test(target)) return null;

  const devMember = memberships.find((m) => isDeveloperRole(m.role));
  if (!devMember) return null;

  const { data: orgRows, error } = await admin
    .from("organizations")
    .select("id")
    .in("id", Array.from(new Set([devMember.org_id, target])))
    .eq("is_active", true);

  if (error || !Array.isArray(orgRows)) return null;
  const activeIds = new Set(orgRows.map((o) => String(o.id)));
  if (!activeIds.has(devMember.org_id) || !activeIds.has(target)) return null;

  return { ...devMember, org_id: target };
}
