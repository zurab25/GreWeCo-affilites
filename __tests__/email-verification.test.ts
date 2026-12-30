import { describe, expect, it } from "vitest";

import {
  EMAIL_NOT_VERIFIED_CODE,
  EMAIL_NOT_VERIFIED_MESSAGE,
  isIdTokenEmailVerified,
} from "@/lib/email-verification";
import {
  clearPendingPartnerRegistration,
  needsPartnerActivation,
  PENDING_PARTNER_REGISTRATION_KEY,
  pendingForEmail,
  readPendingPartnerRegistration,
  writePendingPartnerRegistration,
} from "@/lib/pending-registration";

describe("isIdTokenEmailVerified", () => {
  it("accepts email_verified: true", () => {
    expect(isIdTokenEmailVerified({ email_verified: true })).toBe(true);
  });

  it("rejects email_verified: false", () => {
    expect(isIdTokenEmailVerified({ email_verified: false })).toBe(false);
  });

  it("rejects a missing email_verified claim", () => {
    expect(isIdTokenEmailVerified({})).toBe(false);
  });
});

describe("partner registration email gate constants", () => {
  it("exposes the stable EMAIL_NOT_VERIFIED API code", () => {
    expect(EMAIL_NOT_VERIFIED_CODE).toBe("EMAIL_NOT_VERIFIED");
    expect(EMAIL_NOT_VERIFIED_MESSAGE.toLowerCase()).toContain("verify");
  });
});

describe("pending partner registration storage", () => {
  function memoryStorage(initial: Record<string, string> = {}) {
    const data = { ...initial };
    return {
      getItem: (key: string) => (key in data ? data[key] : null),
      setItem: (key: string, value: string) => {
        data[key] = value;
      },
      removeItem: (key: string) => {
        delete data[key];
      },
      data,
    };
  }

  it("round-trips invite details used after email verification", () => {
    const storage = memoryStorage();
    writePendingPartnerRegistration(
      {
        inviteCode: "  INVITE-1  ",
        displayName: " Partner One ",
        email: " partner@example.com ",
      },
      storage
    );
    expect(storage.data[PENDING_PARTNER_REGISTRATION_KEY]).toBeTruthy();
    expect(readPendingPartnerRegistration(storage)).toEqual({
      inviteCode: "INVITE-1",
      displayName: "Partner One",
      email: "partner@example.com",
    });
    clearPendingPartnerRegistration(storage);
    expect(readPendingPartnerRegistration(storage)).toBeNull();
  });

  it("rejects incomplete pending payloads", () => {
    const storage = memoryStorage({
      [PENDING_PARTNER_REGISTRATION_KEY]: JSON.stringify({
        inviteCode: "",
        displayName: "x",
        email: "a@b.c",
      }),
    });
    expect(readPendingPartnerRegistration(storage)).toBeNull();
  });

  it("parses a raw stored payload used by useSyncExternalStore", async () => {
    const { parsePendingPartnerRegistration } = await import(
      "@/lib/pending-registration"
    );
    expect(parsePendingPartnerRegistration(null)).toBeNull();
    expect(
      parsePendingPartnerRegistration(
        JSON.stringify({
          inviteCode: "ABC",
          displayName: "Pat",
          email: "pat@example.com",
        })
      )
    ).toEqual({
      inviteCode: "ABC",
      displayName: "Pat",
      email: "pat@example.com",
    });
  });
});

describe("needsPartnerActivation", () => {
  const pending = {
    inviteCode: "ABC",
    displayName: "Pat",
    email: "pat@example.com",
  };

  it("covers an account with no profile and no stored details", () => {
    expect(
      needsPartnerActivation({
        hasProfile: false,
        isAffiliate: false,
        pending: null,
      })
    ).toBe(true);
  });

  it("leaves affiliates and existing company accounts alone", () => {
    expect(
      needsPartnerActivation({ hasProfile: true, isAffiliate: true, pending })
    ).toBe(false);
    expect(
      needsPartnerActivation({
        hasProfile: true,
        isAffiliate: false,
        pending: null,
      })
    ).toBe(false);
  });

  it("ignores details stored for another account", () => {
    expect(pendingForEmail(pending, "PAT@example.com")).toEqual(pending);
    expect(pendingForEmail(pending, "other@example.com")).toBeNull();
    expect(pendingForEmail(pending, null)).toBeNull();
  });
});
