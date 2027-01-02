/**
 * Decide how to apply an Arena `conversion_reversal` to a commission ledger row.
 *
 * Unpaid commissions are voided. A paid commission keeps its `paid` status and
 * is flagged for admin review: the money has left, and no negative payout is
 * ever created automatically.
 */

export type CommissionReversalSnapshot = {
  affiliateId: string;
  status: string;
  orderAmountUsd: number;
  commissionAmountUsd: number;
  reverseReason?: string | null;
  needsAdminReview?: boolean | null;
};

export type ConversionReversalDecision =
  | { action: "ignore"; reason: "COMMISSION_NOT_FOUND" | "AFFILIATE_MISMATCH" }
  | { action: "duplicate"; commissionId: string; needsAdminReview: boolean }
  | {
      action: "reverse";
      commissionId: string;
      previousStatus: string;
      nextStatus: string;
      orderAmountUsd: number;
      /** Amount removed from pending earnings; 0 unless the row was unpaid. */
      voidedAmountUsd: number;
      commissionAmountUsd: number;
      needsAdminReview: boolean;
    };

export const CONVERSION_REVERSAL_REASON = "conversion_reversal" as const;

function nonNegative(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, v) : 0;
}

/** Subtract without going below zero (older commissions never added to directBonus). */
export function subtractFloored(current: unknown, amount: number): number {
  return Math.max(0, nonNegative(current) - amount);
}

export function decideConversionReversal(
  commissionId: string,
  affiliateUid: string,
  commission: CommissionReversalSnapshot | null
): ConversionReversalDecision {
  if (!commission) {
    return { action: "ignore", reason: "COMMISSION_NOT_FOUND" };
  }
  if (commission.affiliateId !== affiliateUid) {
    return { action: "ignore", reason: "AFFILIATE_MISMATCH" };
  }
  if (commission.reverseReason === CONVERSION_REVERSAL_REASON) {
    return {
      action: "duplicate",
      commissionId,
      needsAdminReview: commission.needsAdminReview === true,
    };
  }

  const previousStatus = commission.status || "pending";
  const commissionAmountUsd = nonNegative(commission.commissionAmountUsd);
  const unpaid = previousStatus === "pending" || previousStatus === "approved";
  // Anything other than a known unpaid or cancelled state may involve money
  // already sent, so leave the row's status alone and ask an admin.
  const needsAdminReview = !unpaid && previousStatus !== "cancelled";

  return {
    action: "reverse",
    commissionId,
    previousStatus,
    nextStatus: unpaid ? "cancelled" : previousStatus,
    orderAmountUsd: nonNegative(commission.orderAmountUsd),
    voidedAmountUsd: unpaid ? commissionAmountUsd : 0,
    commissionAmountUsd,
    needsAdminReview,
  };
}

export function clawbackOpsDocId(orderId: string): string {
  return `commission_clawback_${orderId}`;
}
