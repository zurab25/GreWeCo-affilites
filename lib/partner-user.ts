/**
 * Shared helpers for affiliate user profile merges.
 * Never overwrite an existing role or regenerate an existing referralId.
 */

export type ExistingUserFields = {
  role?: unknown;
  referralId?: unknown;
  displayName?: unknown;
  email?: unknown;
};

export function readExistingRole(data: ExistingUserFields): string | null {
  return typeof data.role === "string" && data.role.length > 0
    ? data.role
    : null;
}

export function readExistingReferralId(
  data: ExistingUserFields
): string | null {
  return typeof data.referralId === "string" && data.referralId.length > 0
    ? data.referralId
    : null;
}

/**
 * Build the users/{uid} patch for partner registration.
 * Existing role and referralId are preserved; only missing fields are filled.
 */
export function buildPartnerUserUpdates(options: {
  existing: ExistingUserFields | null;
  displayName: string;
  email: string;
  generateReferralId: () => string;
  affiliateProfileId: string;
}): {
  referralId: string;
  role: string;
  isCreate: boolean;
  userUpdates: Record<string, unknown>;
  createPayload: Record<string, unknown>;
} {
  const existingData = options.existing ?? {};
  const existingRole = readExistingRole(existingData);
  const existingReferralId = readExistingReferralId(existingData);
  const referralId = existingReferralId ?? options.generateReferralId();
  const role = existingRole ?? "affiliate";

  const earnings = {
    directBonus: 0,
    pendingFirstSale: 0,
    pendingCarbon: 0,
    pendingTimber: 0,
    paidOut: 0,
  };
  const stats = { clicks: 0, conversions: 0, earningsUsd: 0 };

  if (options.existing) {
    const userUpdates: Record<string, unknown> = {
      affiliateProfileId: options.affiliateProfileId,
    };
    if (!options.existing.displayName) {
      userUpdates.displayName = options.displayName;
    }
    if (!options.existing.email) {
      userUpdates.email = options.email;
    }
    if (!existingRole) {
      userUpdates.role = "affiliate";
    }
    if (!existingReferralId) {
      userUpdates.referralId = referralId;
    }
    return {
      referralId,
      role,
      isCreate: false,
      userUpdates,
      createPayload: {},
    };
  }

  return {
    referralId,
    role,
    isCreate: true,
    userUpdates: {},
    createPayload: {
      role,
      displayName: options.displayName,
      email: options.email,
      referralId,
      affiliateProfileId: options.affiliateProfileId,
      earnings,
      stats,
    },
  };
}

export function isAffiliateRole(role: string | null | undefined): boolean {
  return role === "affiliate";
}
