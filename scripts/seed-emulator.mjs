#!/usr/bin/env node
/**
 * Seed Firebase Auth + Firestore emulators for local partner flows.
 * Usage: node scripts/seed-emulator.mjs
 * Requires Auth (9099) and Firestore (8080) emulators running.
 */

import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "greweco-bf4e0";

initializeApp({ projectId: PROJECT_ID });

const auth = getAuth();
const db = getFirestore();

const SEED = {
  affiliate: {
    email: "partner@example.com",
    password: "partner-pass-123",
    displayName: "Seed Partner",
    referralId: "SEEDPART",
    uid: "seed-affiliate-uid",
  },
  company: {
    email: "company@example.com",
    password: "company-pass-123",
    displayName: "Arena Company",
    referralId: "COMPANY1",
    uid: "seed-company-uid",
  },
  inviteFresh: "INVITE-FRESH-001",
  inviteUsed: "INVITE-USED-001",
  orderId: "order-seed-001",
};

async function upsertAuthUser({ uid, email, password, displayName }) {
  try {
    await auth.getUser(uid);
    await auth.updateUser(uid, { email, password, displayName, emailVerified: true });
  } catch {
    await auth.createUser({
      uid,
      email,
      password,
      displayName,
      emailVerified: true,
    });
  }
}

async function main() {
  console.log(`Seeding project ${PROJECT_ID} against emulators…`);

  await upsertAuthUser(SEED.affiliate);
  await upsertAuthUser(SEED.company);

  await db.collection("users").doc(SEED.affiliate.uid).set({
    role: "affiliate",
    displayName: SEED.affiliate.displayName,
    email: SEED.affiliate.email,
    referralId: SEED.affiliate.referralId,
    affiliateProfileId: SEED.affiliate.uid,
    createdAt: FieldValue.serverTimestamp(),
    earnings: {
      // Matches the $100 seeded order (all-time volume; never reset monthly)
      directBonus: 100,
      pendingFirstSale: 10,
      pendingCarbon: 0,
      pendingTimber: 0,
      paidOut: 0,
    },
    // Denormalized counters kept in sync with clicks_analytics + commissions seed
    stats: { clicks: 1, conversions: 1, earningsUsd: 10 },
  });

  await db.collection("affiliateProfiles").doc(SEED.affiliate.uid).set({
    role: "affiliate",
    displayName: SEED.affiliate.displayName,
    email: SEED.affiliate.email,
    referralId: SEED.affiliate.referralId,
    createdAt: FieldValue.serverTimestamp(),
    earnings: {
      directBonus: 100,
      pendingFirstSale: 10,
      pendingCarbon: 0,
      pendingTimber: 0,
      paidOut: 0,
    },
    stats: { clicks: 1, conversions: 1, earningsUsd: 10 },
  });

  // Existing Arena company account — must NOT be overwritten by registration
  await db.collection("users").doc(SEED.company.uid).set({
    role: "company",
    displayName: SEED.company.displayName,
    email: SEED.company.email,
    referralId: SEED.company.referralId,
    createdAt: FieldValue.serverTimestamp(),
  });

  await db.collection("invites").doc("invite-fresh").set({
    id: SEED.inviteFresh,
    used: false,
    createdAt: FieldValue.serverTimestamp(),
  });

  await db.collection("invites").doc("invite-used").set({
    id: SEED.inviteUsed,
    used: true,
    usedBy: SEED.affiliate.uid,
    usedAt: FieldValue.serverTimestamp(),
  });

  await db.collection("fiatOrders").doc(SEED.orderId).set({
    status: "completed",
    totalAmountUsd: 100,
    userId: "buyer-seed-001",
    affiliate: { code: SEED.affiliate.referralId },
    createdAt: FieldValue.serverTimestamp(),
  });

  await db.collection("commissions").doc(`commission-${SEED.orderId}`).set({
    affiliateId: SEED.affiliate.uid,
    orderId: SEED.orderId,
    buyerId: "buyer-seed-001",
    orderAmountUsd: 100,
    commissionType: "first_sale",
    commissionRate: 0.1,
    commissionAmountUsd: 10,
    status: "pending",
    createdAt: FieldValue.serverTimestamp(),
  });

  await db.collection("clicks_analytics").doc("click-seed-1").set({
    affiliateId: SEED.affiliate.uid,
    eventType: "click",
    platform: "instagram",
    source: "instagram",
    createdAt: FieldValue.serverTimestamp(),
  });

  await db.collection("clicks_analytics").doc("conversion-seed-1").set({
    affiliateId: SEED.affiliate.uid,
    eventType: "conversion",
    platform: "instagram",
    source: "instagram",
    orderId: SEED.orderId,
    createdAt: FieldValue.serverTimestamp(),
  });

  console.log("Seed complete.");
  console.log(JSON.stringify({
    affiliateLogin: { email: SEED.affiliate.email, password: SEED.affiliate.password },
    companyLogin: { email: SEED.company.email, password: SEED.company.password },
    referralId: SEED.affiliate.referralId,
    invites: { fresh: SEED.inviteFresh, used: SEED.inviteUsed },
    orderId: SEED.orderId,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
