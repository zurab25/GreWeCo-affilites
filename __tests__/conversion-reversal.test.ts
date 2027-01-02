import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";

import { summarizeClicksAnalyticsDocs } from "@/lib/clicks-analytics";
import {
  clawbackOpsDocId,
  CONVERSION_REVERSAL_REASON,
  decideConversionReversal,
  subtractFloored,
} from "@/lib/conversion-reversal";
import { verifyHmacSignature } from "@/app/api/link-event/route";
import {
  buildPartnerPerformance,
  conversionsLabel,
  earningsLabel,
} from "@/lib/partner-performance";
import type { Commission } from "@/lib/commissions";

describe("decideConversionReversal", () => {
  const base = {
    affiliateId: "aff",
    status: "pending",
    orderAmountUsd: 100,
    commissionAmountUsd: 10,
  };
  const decide = (o: Partial<Parameters<typeof decideConversionReversal>[2]>) =>
    decideConversionReversal("commission-1", "aff", { ...base, ...o });

  it("ignores a missing commission (unknown order)", () => {
    expect(decideConversionReversal("commission-x", "aff", null)).toEqual({
      action: "ignore",
      reason: "COMMISSION_NOT_FOUND",
    });
  });

  it("ignores another partner's commission", () => {
    expect(decide({ affiliateId: "other" })).toEqual({
      action: "ignore",
      reason: "AFFILIATE_MISMATCH",
    });
  });

  it.each(["pending", "approved"])("voids a %s commission", (status) => {
    expect(decide({ status })).toEqual({
      action: "reverse",
      commissionId: "commission-1",
      previousStatus: status,
      nextStatus: "cancelled",
      orderAmountUsd: 100,
      voidedAmountUsd: 10,
      commissionAmountUsd: 10,
      needsAdminReview: false,
    });
  });

  it("keeps a paid commission paid and flags admin review", () => {
    expect(decide({ status: "paid" })).toMatchObject({
      action: "reverse",
      nextStatus: "paid",
      voidedAmountUsd: 0,
      needsAdminReview: true,
    });
    expect(clawbackOpsDocId("order-2")).toBe("commission_clawback_order-2");
  });

  it("does not subtract pending earnings for an already cancelled row", () => {
    expect(decide({ status: "cancelled" })).toMatchObject({
      nextStatus: "cancelled",
      voidedAmountUsd: 0,
      needsAdminReview: false,
    });
  });

  it.each(["cancelled", "paid"])("is idempotent once reversed (%s)", (status) => {
    expect(
      decide({
        status,
        reverseReason: CONVERSION_REVERSAL_REASON,
        needsAdminReview: true,
      })
    ).toEqual({
      action: "duplicate",
      commissionId: "commission-1",
      needsAdminReview: true,
    });
  });

  it("never drives counters below zero", () => {
    expect(subtractFloored(300, 100)).toBe(200);
    expect(subtractFloored(40, 100)).toBe(0);
    expect(subtractFloored(undefined, 100)).toBe(0);
  });
});

describe("conversion_reversal HMAC contract (Arena #11)", () => {
  const secret = "test-hmac-secret-for-reversal";

  it("accepts Arena's pipe-delimited signature with eventType=conversion_reversal", () => {
    const payload = {
      eventType: "conversion_reversal" as const,
      affiliateId: "PARTNER42",
      orderId: "order-abc-123",
      buyerId: "buyer-xyz-789",
      timestamp: 1700000000,
    };
    const message = [
      payload.eventType,
      payload.affiliateId,
      payload.orderId,
      payload.buyerId,
      String(payload.timestamp),
    ].join("|");
    const signature = createHmac("sha256", secret).update(message).digest("hex");
    expect(verifyHmacSignature(payload, signature, secret)).toBe(true);
  });

  it("rejects a conversion signature reused on a reversal payload", () => {
    const conversionSig = createHmac("sha256", secret)
      .update("conversion|PARTNER42|order-abc-123|buyer-xyz-789|1700000000")
      .digest("hex");
    expect(
      verifyHmacSignature(
        {
          eventType: "conversion_reversal",
          affiliateId: "PARTNER42",
          orderId: "order-abc-123",
          buyerId: "buyer-xyz-789",
          timestamp: 1700000000,
        },
        conversionSig,
        secret
      )
    ).toBe(false);
  });
});

describe("Overview/Links consistency after conversion_reversal", () => {
  it("nets conversion_reversal against conversion events and drops cancelled commissions", () => {
    const analyticsDocs = [
      { eventType: "click", platform: "instagram" },
      { eventType: "conversion", platform: "instagram", orderId: "o1" },
      {
        eventType: "conversion_reversal",
        platform: "youtube",
        orderId: "o1",
      },
    ];
    const traffic = summarizeClicksAnalyticsDocs(analyticsDocs);
    expect(traffic.totalClicks).toBe(1);
    expect(traffic.totalConversions).toBe(0);
    expect(traffic.byPlatform.instagram.conversions).toBe(0);
    expect(traffic.byPlatform.youtube.conversions).toBe(0);

    const commissions: Commission[] = [
      {
        id: "commission-o1",
        affiliateId: "aff",
        orderId: "o1",
        buyerId: "b",
        orderAmountUsd: 100,
        commissionType: "first_sale",
        commissionRate: 0.1,
        commissionAmountUsd: 10,
        status: "cancelled",
        createdAt: null,
        paidAt: null,
        reversed: true,
      },
    ];

    const performance = buildPartnerPerformance({ analyticsDocs, commissions });
    expect(performance.clicks).toBe(1);
    expect(performance.conversions).toBe(0);
    expect(performance.earningsUsd).toBe(0);
    expect(performance.reversals).toBe(1);
    expect(performance.underReviewUsd).toBe(0);

    const paid = buildPartnerPerformance({
      analyticsDocs,
      commissions: [{ ...commissions[0], status: "paid" }],
    });
    expect(paid.earningsUsd).toBe(10);
    expect(paid.underReviewUsd).toBe(10);
  });

  it("leaves unrelated conversions alone", () => {
    const traffic = summarizeClicksAnalyticsDocs([
      { eventType: "conversion", platform: "x", orderId: "o1" },
      { eventType: "conversion_reversal", platform: "x", orderId: "o2" },
    ]);
    expect(traffic.totalConversions).toBe(1);
    expect(traffic.totalReversals).toBe(0);
  });

  it("describes reversals in the shared labels", () => {
    expect(conversionsLabel(0)).toBe("All-time");
    expect(conversionsLabel(2)).toContain("2 refunded");
    expect(earningsLabel(8)).toContain("$8.00");
  });
});
