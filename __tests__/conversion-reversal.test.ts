import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";

import { summarizeClicksAnalyticsDocs } from "@/lib/clicks-analytics";
import {
  clawbackOpsDocId,
  CONVERSION_REVERSAL_REASON,
  decideConversionReversal,
} from "@/lib/conversion-reversal";
import { verifyHmacSignature } from "@/app/api/link-event/route";
import { buildPartnerPerformance } from "@/lib/partner-performance";
import type { Commission } from "@/lib/commissions";

describe("decideConversionReversal", () => {
  it("ignores a missing commission (unknown order)", () => {
    expect(decideConversionReversal("commission-x", null)).toEqual({
      action: "ignore",
      reason: "COMMISSION_NOT_FOUND",
    });
  });

  it("voids a pending commission without admin review", () => {
    expect(
      decideConversionReversal("commission-1", {
        status: "pending",
        orderAmountUsd: 100,
        commissionAmountUsd: 10,
      })
    ).toEqual({
      action: "void",
      commissionId: "commission-1",
      wasPaid: false,
      orderAmountUsd: 100,
      commissionAmountUsd: 10,
      needsAdminReview: false,
    });
  });

  it("voids a paid commission and flags admin review (no auto negative payout)", () => {
    const decision = decideConversionReversal("commission-2", {
      status: "paid",
      orderAmountUsd: 200,
      commissionAmountUsd: 20,
    });
    expect(decision).toMatchObject({
      action: "void",
      wasPaid: true,
      needsAdminReview: true,
    });
    expect(clawbackOpsDocId("order-2")).toBe("commission_clawback_order-2");
  });

  it("is idempotent once already reversed", () => {
    expect(
      decideConversionReversal("commission-3", {
        status: "cancelled",
        orderAmountUsd: 50,
        commissionAmountUsd: 5,
        reverseReason: CONVERSION_REVERSAL_REASON,
        needsAdminReview: true,
      })
    ).toEqual({
      action: "duplicate",
      commissionId: "commission-3",
      needsAdminReview: true,
    });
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
        platform: "instagram",
        orderId: "o1",
      },
    ];
    const traffic = summarizeClicksAnalyticsDocs(analyticsDocs);
    expect(traffic.totalClicks).toBe(1);
    expect(traffic.totalConversions).toBe(0);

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
        note: "Voided after verified refund",
      },
    ];

    const performance = buildPartnerPerformance({ analyticsDocs, commissions });
    expect(performance.clicks).toBe(1);
    expect(performance.conversions).toBe(0);
    expect(performance.earningsUsd).toBe(0);
  });
});
