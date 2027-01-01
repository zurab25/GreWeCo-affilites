import type { Firestore } from "firebase/firestore";

import {
  computeEarningsSummary,
  fetchAffiliateCommissions,
  type Commission,
  type EarningsSummary,
} from "@/lib/commissions";
import {
  fetchClicksAnalyticsGrouped,
  summarizeClicksAnalyticsDocs,
  type PlatformMetrics,
} from "@/lib/clicks-analytics";

/**
 * Shared partner metrics for Overview and Links.
 *
 * Traffic (clicks / conversions) comes from `clicks_analytics`.
 * Earnings come from the `commissions` ledger (pending + paid, not cancelled).
 *
 * Do not read `users.stats` here — that denormalized counter can drift from the
 * event log (seed data, manual edits, partial writes).
 */
export type PartnerPerformance = {
  clicks: number;
  conversions: number;
  /** Pending + paid commission total (cancelled excluded). */
  earningsUsd: number;
  byPlatform: PlatformMetrics;
  earningsSummary: EarningsSummary;
};

export function earningsUsdFromSummary(summary: EarningsSummary): number {
  return summary.totalPending + summary.totalPaid;
}

export function buildPartnerPerformance(args: {
  analyticsDocs: Array<Record<string, unknown>>;
  commissions: Commission[];
}): PartnerPerformance {
  const traffic = summarizeClicksAnalyticsDocs(args.analyticsDocs);
  const earningsSummary = computeEarningsSummary(args.commissions);
  return {
    clicks: traffic.totalClicks,
    conversions: traffic.totalConversions,
    earningsUsd: earningsUsdFromSummary(earningsSummary),
    byPlatform: traffic.byPlatform,
    earningsSummary,
  };
}

export async function fetchPartnerPerformance(
  db: Firestore,
  affiliateId: string
): Promise<PartnerPerformance> {
  const [traffic, commissions] = await Promise.all([
    fetchClicksAnalyticsGrouped(db, affiliateId),
    fetchAffiliateCommissions(db, affiliateId),
  ]);
  const earningsSummary = computeEarningsSummary(commissions);
  return {
    clicks: traffic.totalClicks,
    conversions: traffic.totalConversions,
    earningsUsd: earningsUsdFromSummary(earningsSummary),
    byPlatform: traffic.byPlatform,
    earningsSummary,
  };
}
