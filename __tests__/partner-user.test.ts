import { describe, it, expect } from "vitest";

import {
  buildPartnerUserUpdates,
  isAffiliateRole,
  readExistingReferralId,
  readExistingRole,
} from "@/lib/partner-user";

describe("partner-user merge helpers", () => {
  it("reads existing role and referralId", () => {
    expect(readExistingRole({ role: "company" })).toBe("company");
    expect(readExistingRole({ role: "" })).toBeNull();
    expect(readExistingReferralId({ referralId: "KEEPME01" })).toBe("KEEPME01");
    expect(readExistingReferralId({ referralId: "" })).toBeNull();
  });

  it("isAffiliateRole only matches affiliate", () => {
    expect(isAffiliateRole("affiliate")).toBe(true);
    expect(isAffiliateRole("company")).toBe(false);
    expect(isAffiliateRole(undefined)).toBe(false);
  });

  it("creates a new affiliate user when none exists", () => {
    const merge = buildPartnerUserUpdates({
      existing: null,
      displayName: "New Partner",
      email: "new@example.com",
      generateReferralId: () => "NEWCODE1",
      affiliateProfileId: "uid-1",
    });

    expect(merge.isCreate).toBe(true);
    expect(merge.role).toBe("affiliate");
    expect(merge.referralId).toBe("NEWCODE1");
    expect(merge.createPayload.role).toBe("affiliate");
    expect(merge.createPayload.referralId).toBe("NEWCODE1");
  });

  it("preserves existing Arena company role and referralId", () => {
    const merge = buildPartnerUserUpdates({
      existing: {
        role: "company",
        referralId: "COMPANY1",
        displayName: "Original",
        email: "original@example.com",
      },
      displayName: "Company Co",
      email: "company@example.com",
      generateReferralId: () => "SHOULDNOT",
      affiliateProfileId: "uid-company",
    });

    expect(merge.isCreate).toBe(false);
    expect(merge.role).toBe("company");
    expect(merge.referralId).toBe("COMPANY1");
    expect(merge.userUpdates.role).toBeUndefined();
    expect(merge.userUpdates.referralId).toBeUndefined();
    expect(merge.userUpdates.displayName).toBeUndefined();
    expect(merge.userUpdates.email).toBeUndefined();
    expect(merge.userUpdates.affiliateProfileId).toBe("uid-company");
  });

  it("fills missing role/referralId without regenerating present fields", () => {
    const merge = buildPartnerUserUpdates({
      existing: { referralId: "KEEPME01" },
      displayName: "Partial",
      email: "partial@example.com",
      generateReferralId: () => "GENCODE1",
      affiliateProfileId: "uid-2",
    });

    expect(merge.referralId).toBe("KEEPME01");
    expect(merge.userUpdates.role).toBe("affiliate");
    expect(merge.userUpdates.referralId).toBeUndefined();
  });
});
