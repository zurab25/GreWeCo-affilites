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
  /** Refunded conversions, already excluded from `conversions`. */
  reversals: number;
  /** Paid commission on refunded orders; still counted in `earningsUsd`. */
  underReviewUsd: number;
  /** Pending + paid commission total (cancelled excluded). */
  earningsUsd: number;
  byPlatform: PlatformMetrics;
  earningsSummary: EarningsSummary;
};

export function earningsUsdFromSummary(summary: EarningsSummary): number {
  return summary.totalPending + summary.totalPaid;
}

export function underReviewUsd(commissions: Commission[]): number {
  return commissions
    .filter((c) => c.reversed && c.status !== "cancelled")
    .reduce((sum, c) => sum + c.commissionAmountUsd, 0);
}

export function conversionsLabel(reversals: number): string {
  return reversals > 0
    ? `All-time · ${reversals} refunded excluded`
    : "All-time";
}

export function earningsLabel(reviewUsd: number): string {
  return reviewUsd > 0
    ? `Includes $${reviewUsd.toFixed(2)} paid, under review`
    : "All-time · pending + paid";
}

function assemble(
  traffic: ReturnType<typeof summarizeClicksAnalyticsDocs>,
  commissions: Commission[]
): PartnerPerformance {
  const earningsSummary = computeEarningsSummary(commissions);
  return {
    clicks: traffic.totalClicks,
    conversions: traffic.totalConversions,
    reversals: traffic.totalReversals,
    earningsUsd: earningsUsdFromSummary(earningsSummary),
    underReviewUsd: underReviewUsd(commissions),
    byPlatform: traffic.byPlatform,
    earningsSummary,
  };
}

export function buildPartnerPerformance(args: {
  analyticsDocs: Array<Record<string, unknown>>;
  commissions: Commission[];
}): PartnerPerformance {
  return assemble(summarizeClicksAnalyticsDocs(args.analyticsDocs), args.commissions);
}

export async function fetchPartnerPerformance(
  db: Firestore,
  affiliateId: string
): Promise<PartnerPerformance> {
  const [traffic, commissions] = await Promise.all([
    fetchClicksAnalyticsGrouped(db, affiliateId),
    fetchAffiliateCommissions(db, affiliateId),
  ]);
  return assemble(traffic, commissions);
}
