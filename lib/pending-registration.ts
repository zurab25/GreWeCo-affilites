export type PendingPartnerRegistration = {
  inviteCode: string;
  displayName: string;
  email: string;
};

// localStorage, not sessionStorage: the email link usually opens a new tab.
export const PENDING_PARTNER_REGISTRATION_KEY =
  "greweco.pendingPartnerRegistration";

export const PENDING_PARTNER_REGISTRATION_EVENT =
  "greweco-pending-partner-registration";

function notifyPendingRegistrationChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(PENDING_PARTNER_REGISTRATION_EVENT));
}

export function parsePendingPartnerRegistration(
  raw: string | null
): PendingPartnerRegistration | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingPartnerRegistration>;
    if (
      typeof parsed.inviteCode !== "string" ||
      typeof parsed.displayName !== "string" ||
      typeof parsed.email !== "string" ||
      !parsed.inviteCode.trim() ||
      !parsed.email.trim()
    ) {
      return null;
    }
    return {
      inviteCode: parsed.inviteCode.trim(),
      displayName: parsed.displayName.trim(),
      email: parsed.email.trim(),
    };
  } catch {
    return null;
  }
}

export function readPendingPartnerRegistration(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null
): PendingPartnerRegistration | null {
  if (!storage) return null;
  return parsePendingPartnerRegistration(
    storage.getItem(PENDING_PARTNER_REGISTRATION_KEY)
  );
}

export function writePendingPartnerRegistration(
  pending: PendingPartnerRegistration,
  storage: Pick<Storage, "setItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null
): void {
  if (!storage) return;
  storage.setItem(
    PENDING_PARTNER_REGISTRATION_KEY,
    JSON.stringify({
      inviteCode: pending.inviteCode.trim(),
      displayName: pending.displayName.trim(),
      email: pending.email.trim(),
    })
  );
  notifyPendingRegistrationChanged();
}

export function clearPendingPartnerRegistration(
  storage: Pick<Storage, "removeItem"> | null | undefined = typeof window !==
  "undefined"
    ? window.localStorage
    : null
): void {
  if (!storage) return;
  storage.removeItem(PENDING_PARTNER_REGISTRATION_KEY);
  notifyPendingRegistrationChanged();
}

export function subscribePendingPartnerRegistration(
  onStoreChange: () => void
): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", onStoreChange);
  window.addEventListener(PENDING_PARTNER_REGISTRATION_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener(
      PENDING_PARTNER_REGISTRATION_EVENT,
      onStoreChange
    );
  };
}

export function getPendingPartnerRegistrationSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(PENDING_PARTNER_REGISTRATION_KEY);
}

export function getPendingPartnerRegistrationServerSnapshot(): null {
  return null;
}

/** Ignore details left in this browser by a different account. */
export function pendingForEmail(
  pending: PendingPartnerRegistration | null,
  email: string | null | undefined
): PendingPartnerRegistration | null {
  if (!pending || !email) return null;
  return pending.email.toLowerCase() === email.toLowerCase() ? pending : null;
}

/**
 * A signed-in account that still has to verify its email or claim an invite.
 * An account with no profile qualifies even without stored details, so
 * verifying on another device does not lead to a dead end.
 */
export function needsPartnerActivation(args: {
  hasProfile: boolean;
  isAffiliate: boolean;
  pending: PendingPartnerRegistration | null;
}): boolean {
  if (args.isAffiliate) return false;
  return !args.hasProfile || args.pending !== null;
}
