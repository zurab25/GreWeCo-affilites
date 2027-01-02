/**
 * Decide how to apply an Arena `conversion_reversal` to a commission ledger row.
 * Paid commissions are still voided in the ledger (so Overview/Links drop them)
 * but flagged for manual clawback — never auto-create a negative payout.
 */

export type CommissionReversalSnapshot = {
  status: string;
  orderAmountUsd: number;
  commissionAmountUsd: number;
  reverseReason?: string | null;
  needsAdminReview?: boolean | null;
};

export type ConversionReversalDecision =
  | { action: "ignore"; reason: "COMMISSION_NOT_FOUND" }
  | { action: "duplicate"; commissionId: string; needsAdminReview: boolean }
  | {
      action: "void";
      commissionId: string;
      wasPaid: boolean;
      orderAmountUsd: number;
      commissionAmountUsd: number;
      needsAdminReview: boolean;
    };

export const CONVERSION_REVERSAL_REASON = "conversion_reversal" as const;

export function decideConversionReversal(
  commissionId: string,
  commission: CommissionReversalSnapshot | null
): ConversionReversalDecision {
  if (!commission) {
    return { action: "ignore", reason: "COMMISSION_NOT_FOUND" };
  }

  const alreadyReversed =
    commission.status === "cancelled" &&
    commission.reverseReason === CONVERSION_REVERSAL_REASON;

  if (alreadyReversed) {
    return {
      action: "duplicate",
      commissionId,
      needsAdminReview: commission.needsAdminReview === true,
    };
  }

  const wasPaid = commission.status === "paid";
  const orderAmountUsd = Number.isFinite(commission.orderAmountUsd)
    ? Math.max(0, commission.orderAmountUsd)
    : 0;
  const commissionAmountUsd = Number.isFinite(commission.commissionAmountUsd)
    ? Math.max(0, commission.commissionAmountUsd)
    : 0;

  return {
    action: "void",
    commissionId,
    wasPaid,
    orderAmountUsd,
    commissionAmountUsd,
    needsAdminReview: wasPaid,
  };
}

export function clawbackOpsDocId(orderId: string): string {
  return `commission_clawback_${orderId}`;
}
