/**
 * Emulator e2e: partner registration, code_check, click, conversion → commission.
 * Skips automatically when Auth/Firestore emulators are not reachable.
 *
 * @vitest-environment node
 *
 * Run:
 *   npm run emulators
 *   npm run test:e2e
 */

import { createHmac } from "crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import {
  getFirestore,
  FieldValue,
  type Firestore,
} from "firebase-admin/firestore";

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "greweco-bf4e0";
const HMAC_SECRET = "test-hmac-secret-for-emulator-e2e-32b";

process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;
process.env.FIRESTORE_EMULATOR_HOST = FS_HOST;
process.env.FIREBASE_PROJECT_ID = PROJECT_ID;
process.env.LINK_EVENT_HMAC_SECRET = HMAC_SECRET;
process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS = "true";

async function emulatorsUp(): Promise<boolean> {
  try {
    await fetch(`http://${AUTH_HOST}/`);
    await fetch(`http://${FS_HOST}/`);
    return true;
  } catch {
    return false;
  }
}

function signPayload(payload: {
  eventType: string;
  affiliateId: string;
  orderId?: string;
  buyerId?: string;
  timestamp?: number;
}) {
  const dataToSign = [
    payload.eventType,
    payload.affiliateId,
    payload.orderId ?? "",
    payload.buyerId ?? "",
    payload.timestamp?.toString() ?? "",
  ].join("|");
  return createHmac("sha256", HMAC_SECRET).update(dataToSign).digest("hex");
}

const ready = await emulatorsUp();

describe.runIf(ready)("emulator affiliate flow", () => {
  let auth: Auth;
  let db: Firestore;

  const runId = `${Date.now()}`;
  const affiliateUid = `e2e-aff-${runId}`;
  const companyUid = `e2e-co-${runId}`;
  // Unique referralId per run so leftover emulator docs cannot collide
  const referralId = `E2E${runId.slice(-6)}`.toUpperCase();
  const orderId = `order-e2e-${runId}`;

  beforeAll(async () => {
    if (getApps().length === 0) {
      initializeApp({ projectId: PROJECT_ID });
    }
    auth = getAuth();
    db = getFirestore();

    await auth.createUser({
      uid: affiliateUid,
      email: `aff-${Date.now()}@example.com`,
      password: "test-pass-123",
      displayName: "E2E Affiliate",
      emailVerified: true,
    });

    await auth.createUser({
      uid: companyUid,
      email: `co-${Date.now()}@example.com`,
      password: "test-pass-123",
      displayName: "E2E Company",
      emailVerified: true,
    });

    await db.collection("users").doc(companyUid).set({
      role: "company",
      referralId: "KEEPCOMP",
      displayName: "E2E Company",
      email: `co-keep@example.com`,
      createdAt: FieldValue.serverTimestamp(),
    });

    await db.collection("users").doc(affiliateUid).set({
      role: "affiliate",
      referralId,
      displayName: "E2E Affiliate",
      email: `aff-keep@example.com`,
      createdAt: FieldValue.serverTimestamp(),
      earnings: {
        directBonus: 0,
        pendingFirstSale: 0,
        pendingCarbon: 0,
        pendingTimber: 0,
        paidOut: 0,
      },
      stats: { clicks: 0, conversions: 0, earningsUsd: 0 },
    });

    await db.collection("fiatOrders").doc(orderId).set({
      status: "completed",
      totalAmountUsd: 200,
      userId: "buyer-e2e",
      // Arena attribution shape: affiliate.code (also purchaseDetails.affiliatePartnerCode)
      affiliate: { code: referralId },
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  it("partner-registration route leaves an existing company account intact", async () => {
    const before = (await db.collection("users").doc(companyUid).get()).data()!;
    const profile = { referralId: "KEEPCOMP", earnings: { paidOut: 42 } };
    await db.collection("affiliateProfiles").doc(companyUid).set(profile);
    const code = `INVITE-CO-${runId}`;
    await db.collection("invites").doc(code).set({ id: code, used: false });

    const token = await auth.createCustomToken(companyUid);
    const tokenRes = await fetch(
      `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, returnSecureToken: true }),
      }
    );
    const { idToken } = (await tokenRes.json()) as { idToken: string };

    const { POST } = await import("@/app/api/partner-registration/route");
    const res = await POST(
      new Request("http://localhost/api/partner-registration", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "attacker@example.com",
          displayName: "Should Not Overwrite",
          inviteCode: code,
          idToken,
        }),
      }) as never
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      role: "company",
      referralId: "KEEPCOMP",
      dashboardReady: false,
    });

    const after = (await db.collection("users").doc(companyUid).get()).data()!;
    expect(after).toEqual({ ...before, affiliateProfileId: companyUid });
    const profileAfter = await db
      .collection("affiliateProfiles")
      .doc(companyUid)
      .get();
    expect(profileAfter.data()).toEqual(profile);
  });

  it("code_check returns success + valid + affiliateId", async () => {
    const { POST } = await import("@/app/api/link-event/route");
    const req = new Request("http://localhost/api/link-event", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://arena.grew.eco",
        "x-forwarded-for": "203.0.113.50",
      },
      body: JSON.stringify({
        eventType: "code_check",
        affiliateId: referralId,
      }),
    });
    const res = await POST(req as never);
    const data = await res.json();
    expect(data).toMatchObject({
      success: true,
      valid: true,
      affiliateId: referralId,
    });
  });

  it("records a click against the affiliate UID", async () => {
    const { POST } = await import("@/app/api/link-event/route");
    const req = new Request("http://localhost/api/link-event", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://arena.grew.eco",
        "x-forwarded-for": "203.0.113.51",
      },
      body: JSON.stringify({
        eventType: "click",
        affiliateId: referralId,
        platform: "instagram",
        source: "instagram",
      }),
    });
    const res = await POST(req as never);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);

    const userSnap = await db.collection("users").doc(affiliateUid).get();
    expect(Number(userSnap.data()?.stats?.clicks)).toBeGreaterThanOrEqual(1);
  });

  it("conversion writes commission-{orderId} and bumps directBonus", async () => {
    const { POST } = await import("@/app/api/link-event/route");
    const timestamp = Math.floor(Date.now() / 1000);
    const payload = {
      eventType: "conversion" as const,
      affiliateId: referralId,
      orderId,
      buyerId: "buyer-e2e",
      timestamp,
      platform: "instagram",
    };
    const signature = signPayload(payload);
    const conversionHeaders = {
      "content-type": "application/json",
      origin: "https://arena.grew.eco",
      "x-grew-signature": signature,
      "x-grew-timestamp": String(timestamp),
    };
    const body = JSON.stringify(payload);
    const res = await POST(
      new Request("http://localhost/api/link-event", {
        method: "POST",
        headers: conversionHeaders,
        body,
      }) as never
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.commissionId).toBe(`commission-${orderId}`);
    expect(data.commissionAmountUsd).toBe(20);

    const commission = await db
      .collection("commissions")
      .doc(`commission-${orderId}`)
      .get();
    expect(commission.exists).toBe(true);
    expect(commission.data()?.affiliateId).toBe(affiliateUid);

    const userSnap = await db.collection("users").doc(affiliateUid).get();
    expect(Number(userSnap.data()?.earnings?.directBonus)).toBe(200);
    expect(Number(userSnap.data()?.earnings?.pendingFirstSale)).toBe(20);

    // Fresh Request — body streams are single-use
    const res2 = await POST(
      new Request("http://localhost/api/link-event", {
        method: "POST",
        headers: conversionHeaders,
        body,
      }) as never
    );
    const data2 = await res2.json();
    expect(data2.duplicate || data2.alreadyExists).toBe(true);
  });

  async function idTokenFor(uid: string): Promise<string> {
    const token = await auth.createCustomToken(uid);
    const tokenRes = await fetch(
      `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-api-key`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, returnSecureToken: true }),
      }
    );
    const tokenJson = (await tokenRes.json()) as { idToken?: string };
    expect(tokenJson.idToken).toBeTruthy();
    return tokenJson.idToken!;
  }

  async function sendReversal(
    fields: { affiliateId?: string; orderId: string },
    opts: { ageSeconds?: number; signature?: string | null; bearer?: string } = {}
  ) {
    const { POST } = await import("@/app/api/link-event/route");
    const timestamp = Math.floor(Date.now() / 1000) - (opts.ageSeconds ?? 0);
    // Same shape and headers as Arena's outbox delivery.
    const payload = {
      eventType: "conversion_reversal",
      affiliateId: fields.affiliateId ?? referralId,
      orderId: fields.orderId,
      buyerId: "buyer-e2e",
      source: "instagram",
      timestamp,
    };
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (opts.signature !== null) {
      headers["X-Grew-Signature"] = opts.signature ?? signPayload(payload);
      headers["X-Grew-Timestamp"] = String(timestamp);
    }
    if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
    const res = await POST(
      new Request("http://localhost/api/link-event", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      }) as never
    );
    return { status: res.status, data: await res.json() };
  }

  const userData = async () =>
    (await db.collection("users").doc(affiliateUid).get()).data()!;
  const commissionRef = (id: string) =>
    db.collection("commissions").doc(`commission-${id}`);

  it("rejects unsigned, badly signed, expired and token-only reversals", async () => {
    const bad = await sendReversal({ orderId }, { signature: "00".repeat(32) });
    expect(bad.status).toBe(401);
    expect(bad.data.code).toBe("INVALID_SIGNATURE");

    const stale = await sendReversal({ orderId }, { ageSeconds: 600 });
    expect(stale.status).toBe(401);
    expect(stale.data.code).toBe("INVALID_SIGNATURE");

    const unsigned = await sendReversal(
      { orderId, affiliateId: "NOPE" },
      { signature: null }
    );
    expect(unsigned.status).toBe(401);

    await auth.setCustomUserClaims(affiliateUid, { admin: true });
    const tokenOnly = await sendReversal(
      { orderId },
      { signature: null, bearer: await idTokenFor(affiliateUid) }
    );
    await auth.setCustomUserClaims(affiliateUid, null);
    expect(tokenOnly.status).toBe(401);
    expect(tokenOnly.data.code).toBe("AUTH_REQUIRED");

    expect((await commissionRef(orderId).get()).data()?.status).toBe("pending");
  });

  it("conversion_reversal voids commission, reverses directBonus, and stays idempotent", async () => {
    const [a, b] = await Promise.all([
      sendReversal({ orderId }),
      sendReversal({ orderId }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.data.duplicate, b.data.duplicate].sort()).toEqual([false, true]);
    const first = a.data.duplicate ? b.data : a.data;
    expect(first).toMatchObject({
      success: true,
      voided: true,
      needsAdminReview: false,
      commissionId: `commission-${orderId}`,
      eventId: `conversion-reversal-${orderId}`,
    });

    const commission = (await commissionRef(orderId).get()).data();
    expect(commission?.status).toBe("cancelled");
    expect(commission?.reverseReason).toBe("conversion_reversal");

    const replay = await sendReversal({ orderId });
    expect(replay.data).toMatchObject({ duplicate: true, alreadyExists: true });

    const after = await userData();
    expect(after.earnings.directBonus).toBe(0);
    expect(after.earnings.pendingFirstSale).toBe(0);
    expect(after.stats.conversions).toBe(0);
  });

  it("conversion_reversal flags paid commissions for admin review without negative payouts", async () => {
    const paidOrderId = `order-paid-${runId}`;
    await commissionRef(paidOrderId).set({
      affiliateId: affiliateUid,
      orderId: paidOrderId,
      buyerId: "buyer-e2e",
      orderAmountUsd: 80,
      commissionType: "first_sale",
      commissionRate: 0.1,
      commissionAmountUsd: 8,
      status: "paid",
      createdAt: FieldValue.serverTimestamp(),
    });
    await db.collection("clicks_analytics").add({
      affiliateId: affiliateUid,
      eventType: "conversion",
      platform: "youtube",
      orderId: paidOrderId,
      createdAt: FieldValue.serverTimestamp(),
    });
    await db.collection("users").doc(affiliateUid).update({
      "earnings.directBonus": 80,
      "stats.conversions": 1,
      "stats.earningsUsd": 8,
    });

    const res = await sendReversal({ orderId: paidOrderId });
    expect(res.status).toBe(200);
    expect(res.data).toMatchObject({ voided: false, needsAdminReview: true });

    const commission = (await commissionRef(paidOrderId).get()).data();
    expect(commission).toMatchObject({ status: "paid", needsAdminReview: true });

    const ops = await db
      .collection("ops")
      .doc(`commission_clawback_${paidOrderId}`)
      .get();
    expect(ops.data()).toMatchObject({
      type: "commission_clawback_review",
      commissionAmountUsd: 8,
      acknowledged: false,
    });

    const ledger = await db
      .collection("commissions")
      .where("affiliateId", "==", affiliateUid)
      .get();
    expect(ledger.size).toBe(2);
    expect(ledger.docs.every((d) => d.data().commissionAmountUsd >= 0)).toBe(true);

    const after = await userData();
    expect(after.earnings.directBonus).toBe(0);
    expect(after.earnings.pendingFirstSale).toBe(0);

    const again = await sendReversal({ orderId: paidOrderId });
    expect(again.data).toMatchObject({ duplicate: true, needsAdminReview: true });
  });

  it("ignores unknown partners, unknown orders and other partners' commissions", async () => {
    const otherOrderId = `order-other-${runId}`;
    await commissionRef(otherOrderId).set({
      affiliateId: "someone-else",
      orderId: otherOrderId,
      orderAmountUsd: 50,
      commissionAmountUsd: 5,
      status: "pending",
    });

    const cases: Array<[{ affiliateId?: string; orderId: string }, string]> = [
      [{ affiliateId: `MISSING${runId}`, orderId }, "UNKNOWN_PARTNER"],
      [{ orderId: `missing-${runId}` }, "COMMISSION_NOT_FOUND"],
      [{ orderId: otherOrderId }, "AFFILIATE_MISMATCH"],
    ];
    for (const [fields, reason] of cases) {
      const res = await sendReversal(fields);
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({ ignored: true, reason });
    }
    expect((await commissionRef(otherOrderId).get()).data()?.status).toBe("pending");
  });

  it("Overview and Links performance share clicks_analytics + commissions", async () => {
    const { buildPartnerPerformance } = await import(
      "@/lib/partner-performance"
    );
    const analyticsSnap = await db
      .collection("clicks_analytics")
      .where("affiliateId", "==", affiliateUid)
      .get();
    const commissionSnap = await db
      .collection("commissions")
      .where("affiliateId", "==", affiliateUid)
      .get();

    // Intentionally diverge denormalized users.stats from the event log —
    // both dashboard views must ignore this document.
    await db.collection("users").doc(affiliateUid).update({
      "stats.clicks": 999,
      "stats.conversions": 999,
      "stats.earningsUsd": 999,
    });

    const performance = buildPartnerPerformance({
      analyticsDocs: analyticsSnap.docs.map(
        (d) => d.data() as Record<string, unknown>
      ),
      commissions: commissionSnap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          affiliateId: String(data.affiliateId ?? ""),
          orderId: data.orderId ? String(data.orderId) : null,
          buyerId: data.buyerId ? String(data.buyerId) : null,
          orderAmountUsd: Number(data.orderAmountUsd ?? 0),
          commissionType: "first_sale" as const,
          commissionRate: Number(data.commissionRate ?? 0.1),
          commissionAmountUsd: Number(data.commissionAmountUsd ?? 0),
          status: (data.status as "pending" | "paid" | "cancelled") ?? "pending",
          createdAt: null,
          paidAt: null,
          reversed: data.reverseReason === "conversion_reversal",
        };
      }),
    });

    const userStats = (
      await db.collection("users").doc(affiliateUid).get()
    ).data()?.stats;
    expect(userStats?.clicks).toBe(999);
    expect(performance.clicks).not.toBe(999);
    expect(performance.conversions).not.toBe(999);
    expect(performance.earningsUsd).not.toBe(999);

    // Both conversions above were reversed; only the paid one stays in earnings.
    expect(performance.clicks).toBeGreaterThanOrEqual(1);
    expect(performance.conversions).toBe(0);
    expect(performance.reversals).toBe(2);
    expect(performance.earningsUsd).toBe(8);
    expect(performance.underReviewUsd).toBe(8);
    expect(performance.earningsUsd).toBe(
      performance.earningsSummary.totalPending +
        performance.earningsSummary.totalPaid
    );
  });

  it("invite-check accepts a fresh invite and rejects a used one without claiming", async () => {
    const fresh = `INVITE-CHECK-${Date.now()}`;
    await db.collection("invites").doc(`invite-${fresh}`).set({
      id: fresh,
      used: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    const used = `INVITE-CHECK-USED-${Date.now()}`;
    await db.collection("invites").doc(`invite-${used}`).set({
      id: used,
      used: true,
      usedBy: "someone",
      createdAt: FieldValue.serverTimestamp(),
    });

    const { POST } = await import("@/app/api/invite-check/route");
    const ok = await POST(
      new Request("http://localhost/api/invite-check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: fresh }),
      }) as never
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ valid: true });

    const blocked = await POST(
      new Request("http://localhost/api/invite-check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: used }),
      }) as never
    );
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toMatchObject({ code: "INVITE_USED" });

    const freshSnap = await db.collection("invites").doc(`invite-${fresh}`).get();
    expect(freshSnap.data()?.used).toBe(false);
  });

  it("invite-check limits repeated guesses from one address", async () => {
    const { POST } = await import("@/app/api/invite-check/route");
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const res = await POST(
        new Request("http://localhost/api/invite-check", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.77",
          },
          body: JSON.stringify({ inviteCode: `GUESS-${i}` }),
        }) as never
      );
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(400));
    expect(statuses[10]).toBe(429);
  });

  it("partner-registration rejects an unverified email even with a valid invite", async () => {
    const newUid = `e2e-unverified-${Date.now()}`;
    const email = `unverified-${Date.now()}@example.com`;
    await auth.createUser({
      uid: newUid,
      email,
      password: "test-pass-123",
      displayName: "Unverified Partner",
      emailVerified: false,
    });

    const freshInvite = `INVITE-UNVER-${Date.now()}`;
    await db.collection("invites").doc(`invite-${freshInvite}`).set({
      id: freshInvite,
      used: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    const { POST } = await import("@/app/api/partner-registration/route");
    const res = await POST(
      new Request("http://localhost/api/partner-registration", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          displayName: "Unverified Partner",
          inviteCode: freshInvite,
          idToken: await idTokenFor(newUid),
        }),
      }) as never
    );
    const data = await res.json();
    expect(res.status).toBe(401);
    expect(data.code).toBe("EMAIL_NOT_VERIFIED");

    const inviteSnap = await db.collection("invites").doc(`invite-${freshInvite}`).get();
    expect(inviteSnap.data()?.used).toBe(false);
    const userSnap = await db.collection("users").doc(newUid).get();
    expect(userSnap.exists).toBe(false);
  });

  it("partner-registration activates only after email_verified", async () => {
    const newUid = `e2e-reg-${Date.now()}`;
    const email = `reg-${Date.now()}@example.com`;
    await auth.createUser({
      uid: newUid,
      email,
      password: "test-pass-123",
      displayName: "Fresh Partner",
      emailVerified: false,
    });

    const freshInvite = `INVITE-REG-${Date.now()}`;
    await db.collection("invites").doc(`invite-${freshInvite}`).set({
      id: freshInvite,
      used: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    const { POST } = await import("@/app/api/partner-registration/route");

    const blocked = await POST(
      new Request("http://localhost/api/partner-registration", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          displayName: "Fresh Partner",
          inviteCode: freshInvite,
          idToken: await idTokenFor(newUid),
        }),
      }) as never
    );
    expect(blocked.status).toBe(401);

    await auth.updateUser(newUid, { emailVerified: true });

    const res = await POST(
      new Request("http://localhost/api/partner-registration", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email,
          displayName: "Fresh Partner",
          inviteCode: freshInvite,
          idToken: await idTokenFor(newUid),
        }),
      }) as never
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.dashboardReady).toBe(true);
    expect(typeof data.referralId).toBe("string");

    const userSnap = await db.collection("users").doc(newUid).get();
    expect(userSnap.data()?.role).toBe("affiliate");
    expect(userSnap.data()?.referralId).toBe(data.referralId);
  });
});

describe.runIf(!ready)("emulator affiliate flow (skipped)", () => {
  it("skips because Auth/Firestore emulators are not running", () => {
    expect(ready).toBe(false);
  });
});
