import { describe, expect, it } from "vitest";

import { summarizeClicksAnalyticsDocs } from "@/lib/clicks-analytics";
import type { Commission } from "@/lib/commissions";
import {
  buildPartnerPerformance,
  earningsUsdFromSummary,
} from "@/lib/partner-performance";

function commission(
  partial: Partial<Commission> & Pick<Commission, "id" | "commissionAmountUsd" | "status">
): Commission {
  return {
    affiliateId: "aff-1",
    orderId: null,
    buyerId: null,
    orderAmountUsd: 0,
    commissionType: "first_sale",
    commissionRate: 0.1,
    createdAt: null,
    paidAt: null,
    ...partial,
  };
}

describe("summarizeClicksAnalyticsDocs", () => {
  it("counts event rows and aggregate rows into the same totals", () => {
    const result = summarizeClicksAnalyticsDocs([
      { eventType: "click", platform: "instagram" },
      { eventType: "click", platform: "facebook" },
      { eventType: "conversion", platform: "instagram" },
      { clicks: 3, conversions: 1, platform: "youtube" },
      // Unknown platform still counts toward totals
      { eventType: "click", platform: "tiktok" },
    ]);

    expect(result.totalClicks).toBe(6);
    expect(result.totalConversions).toBe(2);
    expect(result.byPlatform.instagram).toEqual({ clicks: 1, conversions: 1 });
    expect(result.byPlatform.facebook).toEqual({ clicks: 1, conversions: 0 });
    expect(result.byPlatform.youtube).toEqual({ clicks: 3, conversions: 1 });
    expect(result.byPlatform.x).toEqual({ clicks: 0, conversions: 0 });
  });

  it("does not invent the inflated users.stats values from a thin event log", () => {
    // Seed used to set users.stats.clicks = 12 with only one analytics event.
    const result = summarizeClicksAnalyticsDocs([
      { eventType: "click", platform: "instagram" },
    ]);
    expect(result.totalClicks).toBe(1);
    expect(result.totalConversions).toBe(0);
  });
});

describe("buildPartnerPerformance", () => {
  it("uses clicks_analytics for traffic and commissions for earnings", () => {
    const performance = buildPartnerPerformance({
      analyticsDocs: [
        { eventType: "click", platform: "instagram" },
        { eventType: "conversion", platform: "instagram" },
      ],
      commissions: [
        commission({
          id: "c1",
          commissionAmountUsd: 10,
          status: "pending",
        }),
        commission({
          id: "c2",
          commissionAmountUsd: 5,
          status: "paid",
        }),
        commission({
          id: "c3",
          commissionAmountUsd: 99,
          status: "cancelled",
        }),
      ],
    });

    expect(performance.clicks).toBe(1);
    expect(performance.conversions).toBe(1);
    expect(performance.earningsUsd).toBe(15);
    expect(performance.byPlatform.instagram).toEqual({
      clicks: 1,
      conversions: 1,
    });
  });

  it("keeps Overview and Links figures identical for the same inputs", () => {
    const docs = [
      { eventType: "click", platform: "x" },
      { eventType: "click", platform: "x" },
      { eventType: "conversion", source: "twitter" },
    ];
    const commissions = [
      commission({ id: "a", commissionAmountUsd: 7.5, status: "pending" }),
    ];

    const overview = buildPartnerPerformance({
      analyticsDocs: docs,
      commissions,
    });
    const links = buildPartnerPerformance({
      analyticsDocs: docs,
      commissions,
    });

    expect(overview.clicks).toBe(links.clicks);
    expect(overview.conversions).toBe(links.conversions);
    expect(overview.earningsUsd).toBe(links.earningsUsd);
    expect(overview.byPlatform).toEqual(links.byPlatform);
    expect(earningsUsdFromSummary(overview.earningsSummary)).toBe(7.5);
  });
});
