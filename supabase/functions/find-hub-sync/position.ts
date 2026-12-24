/**
 * Find タグの表示位置を決める純粋関数。
 *
 * タグの座標は近くを通ったスマホの位置から推定されるため、同じ方向に数十m ずれ続けることがある。
 * 利用者が登録した補正位置（anchor）の近くにいる間は補正位置を表示し、
 * 粗い測位では直前の良い位置を上書きしない。
 */

/** 誤差がこの値以上（または不明）の測位を「粗い」とみなす */
export const COARSE_ACCURACY_M = 100;
/** 現在位置よりこの倍数以上粗い測位だけを抑制する */
export const COARSE_RATIO = 3;
/** 誤差不明の測位で、移動とは言い切れないとみなす距離 */
export const UNKNOWN_ACCURACY_HOLD_M = 200;
/** 直前の良い位置を保持する上限時間 */
export const HOLD_MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** 補正位置とみなす範囲の最小値と、誤差に足す余裕 */
export const ANCHOR_MIN_RADIUS_M = 75;
export const ANCHOR_ACCURACY_MARGIN_M = 30;

export interface PositionState {
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  /** 表示中の位置を裏付けた測位の時刻 */
  positionAt: string;
  lastSeenAt: string;
  anchorLat: number | null;
  anchorLng: number | null;
  anchorRawLat: number | null;
  anchorRawLng: number | null;
}

export interface PositionReading {
  lat: number;
  lng: number;
  accuracy: number | null;
  seenAtMs: number;
}

export interface ResolvedPosition {
  mode: "raw" | "anchor" | "held";
  lat: number;
  lng: number;
  accuracy: number | null;
  positionAt: string;
}

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Android 側は誤差を取得できないとき 0 を返すため、0 以下は不明として扱う */
export function knownAccuracy(accuracy: number | null | undefined): number | null {
  return accuracy != null && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : null;
}

export function isShowingAnchor(p: PositionState): boolean {
  return p.anchorLat != null && p.anchorLng != null && p.lat === p.anchorLat && p.lng === p.anchorLng;
}

function isNearAnchor(prev: PositionState, reading: PositionReading, acc: number | null, showingAnchor: boolean): boolean {
  if (prev.anchorLat == null || prev.anchorLng == null) return false;
  // 補正位置を離れた後は、誤差の大きい測位だけで補正位置へ引き戻さない
  const usableAcc = showingAnchor ? (acc ?? 0) : Math.min(acc ?? 0, COARSE_ACCURACY_M);
  const radius = Math.max(ANCHOR_MIN_RADIUS_M, usableAcc + ANCHOR_ACCURACY_MARGIN_M);
  if (distanceMeters(prev.anchorLat, prev.anchorLng, reading.lat, reading.lng) <= radius) return true;
  return prev.anchorRawLat != null && prev.anchorRawLng != null &&
    distanceMeters(prev.anchorRawLat, prev.anchorRawLng, reading.lat, reading.lng) <= radius;
}

function shouldHoldCurrent(prev: PositionState, reading: PositionReading, acc: number | null, showingAnchor: boolean): boolean {
  if (prev.lat == null || prev.lng == null) return false;
  if (acc != null && acc < COARSE_ACCURACY_M) return false;

  const currentAcc = knownAccuracy(prev.accuracy);
  if (!showingAnchor) {
    // 現在位置の誤差も不明なら、どちらが良いか判断できないので新しい測位を採用する
    if (currentAcc == null) return false;
    if (acc != null && acc < currentAcc * COARSE_RATIO) return false;
    if (acc == null && currentAcc >= COARSE_ACCURACY_M) return false;
  }

  const positionMs = Date.parse(prev.positionAt || prev.lastSeenAt);
  if (!Number.isFinite(positionMs) || reading.seenAtMs - positionMs > HOLD_MAX_AGE_MS) return false;

  const dist = distanceMeters(prev.lat, prev.lng, reading.lat, reading.lng);
  return dist <= (acc ?? UNKNOWN_ACCURACY_HOLD_M);
}

export function resolvePosition(prev: PositionState | null, reading: PositionReading): ResolvedPosition {
  const acc = knownAccuracy(reading.accuracy);
  const seenAt = new Date(reading.seenAtMs).toISOString();
  const raw: ResolvedPosition = {
    mode: "raw",
    lat: reading.lat,
    lng: reading.lng,
    accuracy: acc,
    positionAt: seenAt,
  };
  if (!prev) return raw;

  const showingAnchor = isShowingAnchor(prev);
  const held = (): ResolvedPosition => ({
    mode: "held",
    lat: prev.lat as number,
    lng: prev.lng as number,
    accuracy: prev.accuracy,
    positionAt: prev.positionAt || prev.lastSeenAt,
  });

  // 補正位置から離れた場所にいるときは、保持の判定を先に行う
  if (!showingAnchor && shouldHoldCurrent(prev, reading, acc, false)) return held();

  if (isNearAnchor(prev, reading, acc, showingAnchor)) {
    return {
      mode: "anchor",
      lat: prev.anchorLat as number,
      lng: prev.anchorLng as number,
      accuracy: showingAnchor ? prev.accuracy : null,
      positionAt: seenAt,
    };
  }

  if (showingAnchor && shouldHoldCurrent(prev, reading, acc, true)) return held();
  return raw;
}
