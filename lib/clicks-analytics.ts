import {
  collection,
  getDocs,
  query,
  where,
  type Firestore,
} from "firebase/firestore";

import {
  type ArenaPlatformKey,
  isArenaPlatformKey,
} from "@/lib/platforms";

export type PlatformMetrics = Record<
  ArenaPlatformKey,
  { clicks: number; conversions: number }
>;

export function emptyByPlatform(): PlatformMetrics {
  return {
    instagram: { clicks: 0, conversions: 0 },
    facebook: { clicks: 0, conversions: 0 },
    x: { clicks: 0, conversions: 0 },
    youtube: { clicks: 0, conversions: 0 },
  };
}

/** Normalize Firestore platform / source strings to our channel keys */
export function normalizeAnalyticsPlatform(
  raw: unknown
): ArenaPlatformKey | null {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (s === "twitter") return "x";
  if (isArenaPlatformKey(s)) return s;
  return null;
}

/**
 * Pure aggregation over `clicks_analytics` documents.
 * Supports (a) aggregate rows with numeric `clicks` / `conversions`, or
 * (b) per-event rows with `eventType` / `type` of `click` | `conversion`.
 *
 * Totals include events with an unknown platform; channel buckets only count
 * recognized Arena platforms.
 */
export function summarizeClicksAnalyticsDocs(
  docs: Array<Record<string, unknown>>
): {
  byPlatform: PlatformMetrics;
  totalClicks: number;
  totalConversions: number;
} {
  const byPlatform = emptyByPlatform();
  let totalClicks = 0;
  let totalConversions = 0;
  let totalReversals = 0;
  const reversalsByPlatform = emptyByPlatform();

  for (const d of docs) {
    const platformRaw = d.platform ?? d.source;
    const pk = normalizeAnalyticsPlatform(platformRaw);

    const hasAggregate =
      typeof d.clicks === "number" ||
      typeof d.conversions === "number" ||
      typeof d.clicks === "string" ||
      typeof d.conversions === "string";

    if (hasAggregate) {
      const c = Number(d.clicks) || 0;
      const v = Number(d.conversions) || 0;
      totalClicks += c;
      totalConversions += v;
      if (pk) {
        byPlatform[pk].clicks += c;
        byPlatform[pk].conversions += v;
      }
      continue;
    }

    const kind = String(d.eventType ?? d.type ?? "")
      .trim()
      .toLowerCase();

    if (kind === "click" || kind === "clicks") {
      totalClicks += 1;
      if (pk) byPlatform[pk].clicks += 1;
    } else if (
      kind === "conversion" ||
      kind === "conversions" ||
      kind === "convert"
    ) {
      totalConversions += 1;
      if (pk) byPlatform[pk].conversions += 1;
    } else if (
      kind === "conversion_reversal" ||
      kind === "conversion-reversal"
    ) {
      // Arena refund clawback — net against conversion events for Overview/Links.
      totalReversals += 1;
      if (pk) reversalsByPlatform[pk].conversions += 1;
    }
  }

  totalConversions = Math.max(0, totalConversions - totalReversals);
  for (const key of Object.keys(byPlatform) as Array<keyof PlatformMetrics>) {
    byPlatform[key].conversions = Math.max(
      0,
      byPlatform[key].conversions - reversalsByPlatform[key].conversions
    );
  }

  return { byPlatform, totalClicks, totalConversions };
}

/**
 * Fetch `clicks_analytics` for an affiliate and group by platform.
 */
export async function fetchClicksAnalyticsGrouped(
  db: Firestore,
  affiliateId: string
): Promise<{
  byPlatform: PlatformMetrics;
  totalClicks: number;
  totalConversions: number;
}> {
  const q = query(
    collection(db, "clicks_analytics"),
    where("affiliateId", "==", affiliateId)
  );

  const snap = await getDocs(q);
  const docs = snap.docs.map((docSnap) => docSnap.data() as Record<string, unknown>);
  return summarizeClicksAnalyticsDocs(docs);
}
