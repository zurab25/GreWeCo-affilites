"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type DocumentData,
} from "firebase/firestore";

import { EMAIL_NOT_VERIFIED_CODE } from "@/lib/email-verification";
import { getFirebaseClients, isFirebaseConfigured } from "@/lib/firebase";
import { isAffiliateRole } from "@/lib/partner-user";
import {
  clearPendingPartnerRegistration,
  writePendingPartnerRegistration,
  type PendingPartnerRegistration,
} from "@/lib/pending-registration";
import { generateReferralId } from "@/lib/utils";

const AFFILIATES_API_BASE =
  typeof window !== "undefined"
    ? window.location.origin
    : "https://affiliates.grew.eco";

export type UserProfile = {
  referralId: string;
  displayName: string | null;
  createdAt?: unknown;
  role?: string;
  earnings?: {
    directBonus?: number;
    pendingFirstSale?: number;
    pendingCarbon?: number;
    pendingTimber?: number;
    paidOut?: number;
  };
  stats?: {
    clicks: number;
    conversions: number;
    earningsUsd: number;
  };
};

type AuthContextValue = {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  configured: boolean;
  isAffiliate: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    inviteCode: string
  ) => Promise<void>;
  completePartnerRegistration: (
    pending: PendingPartnerRegistration
  ) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function mapUserProfile(
  d: DocumentData,
  fallbackName: string | null
): UserProfile {
  const stats = d.stats as UserProfile["stats"] | undefined;
  return {
    referralId: String(d.referralId ?? ""),
    displayName: (d.displayName as string | null) ?? fallbackName,
    createdAt: d.createdAt,
    role: d.role as string | undefined,
    earnings: d.earnings as UserProfile["earnings"],
    stats: stats
      ? {
          clicks: Number(stats.clicks) || 0,
          conversions: Number(stats.conversions) || 0,
          earningsUsd: Number(stats.earningsUsd) || 0,
        }
      : { clicks: 0, conversions: 0, earningsUsd: 0 },
  };
}

/**
 * Load users/{uid}. Migrate legacy affiliates/{uid} once.
 * Never create a brand-new affiliate profile on login (invite-only).
 */
async function loadUserProfile(
  uid: string,
  email: string | null,
  displayName: string | null
): Promise<UserProfile | null> {
  const clients = getFirebaseClients();
  if (!clients) return null;

  const { db } = clients;
  const userRef = doc(db, "users", uid);
  let snap = await getDoc(userRef);

  if (!snap.exists()) {
    const legacyRef = doc(db, "affiliates", uid);
    const legacy = await getDoc(legacyRef);
    if (legacy.exists()) {
      const d = legacy.data() as DocumentData;
      const existingRole =
        typeof d.role === "string" && d.role.length > 0 ? d.role : "affiliate";
      const existingReferralId =
        typeof d.referralId === "string" && d.referralId.length > 0
          ? d.referralId
          : generateReferralId();
      await setDoc(userRef, {
        role: existingRole,
        referralId: existingReferralId,
        displayName: (d.displayName as string | null) ?? displayName,
        email: email ?? d.email,
        createdAt: d.createdAt ?? serverTimestamp(),
        earnings: {
          directBonus: 0,
          pendingFirstSale: 0,
          pendingCarbon: 0,
          pendingTimber: 0,
          paidOut: 0,
          ...(typeof d.earnings === "object" && d.earnings ? d.earnings : {}),
        },
        stats:
          d.stats ?? { clicks: 0, conversions: 0, earningsUsd: 0 },
      });
      snap = await getDoc(userRef);
    }
  }

  if (!snap.exists()) return null;
  return mapUserProfile(snap.data(), displayName);
}

class InviteError extends Error {}

const INVITE_ERR = "Invalid or expired invite code";

async function activatePartnerAccount(args: {
  uid: string;
  email: string | null;
  displayName: string;
  inviteCode: string;
  idToken: string;
}): Promise<{ referralId?: string }> {
  const response = await fetch(
    `${AFFILIATES_API_BASE}/api/partner-registration`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: args.uid,
        email: args.email,
        displayName: args.displayName,
        inviteCode: args.inviteCode,
        idToken: args.idToken,
      }),
    }
  );

  if (response.ok) {
    return (await response.json().catch(() => ({}))) as {
      referralId?: string;
    };
  }

  const errorData = await response.json().catch(() => ({}));
  const errorCode = (errorData as { code?: string }).code;
  const errorMessage = (errorData as { error?: string }).error;

  if (errorCode === "INVALID_INVITE" || errorCode === "INVITE_USED") {
    throw new InviteError(errorMessage || INVITE_ERR);
  }

  if (errorCode === EMAIL_NOT_VERIFIED_CODE) {
    throw new Error(
      errorMessage ||
        "Verify your email before your partner account can be activated."
    );
  }

  throw new Error(
    errorMessage || "Registration failed. Please check your invite code."
  );
}

async function sendVerification(user: User): Promise<void> {
  try {
    await sendEmailVerification(user, {
      url: `${window.location.origin}/register`,
    });
  } catch (e) {
    // Without an authorized domain Firebase rejects the return link. The email
    // itself still works, so send it without one.
    if ((e as { code?: string }).code !== "auth/unauthorized-continue-uri") {
      throw e;
    }
    await sendEmailVerification(user);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(() => isFirebaseConfigured());
  const configured = isFirebaseConfigured();

  useEffect(() => {
    if (!configured) {
      return;
    }
    const clients = getFirebaseClients();
    if (!clients) {
      return;
    }

    const unsub = onAuthStateChanged(clients.auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setLoading(false);
        return;
      }
      // Hold the gate until the profile resolves, or affiliates briefly see
      // the "access required" notice after signing in.
      setLoading(true);
      try {
        const p = await loadUserProfile(
          nextUser.uid,
          nextUser.email,
          nextUser.displayName
        );
        setProfile(p);
      } catch {
        setProfile(null);
      } finally {
        setLoading(false);
      }
    });

    return () => unsub();
  }, [configured]);

  const refreshProfile = useCallback(async () => {
    const clients = getFirebaseClients();
    if (!user || !clients) return;
    const snap = await getDoc(doc(clients.db, "users", user.uid));
    if (snap.exists()) {
      setProfile(mapUserProfile(snap.data(), user.displayName));
    } else {
      setProfile(null);
    }
  }, [user]);

  const signIn = useCallback(async (email: string, password: string) => {
    const clients = getFirebaseClients();
    if (!clients) throw new Error("Firebase is not configured.");
    await signInWithEmailAndPassword(clients.auth, email, password);
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      inviteCode: string
    ): Promise<void> => {
      const clients = getFirebaseClients();
      if (!clients) throw new Error("Firebase is not configured.");

      const trimmed = inviteCode.trim();
      if (!trimmed) {
        throw new Error("Invite code is required.");
      }

      // Fail fast on bad/used invites before creating an Auth user.
      const inviteCheck = await fetch(`${AFFILIATES_API_BASE}/api/invite-check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: trimmed }),
      });
      if (!inviteCheck.ok) {
        const errorData = await inviteCheck.json().catch(() => ({}));
        throw new Error(
          (errorData as { error?: string }).error || INVITE_ERR
        );
      }

      let cred;
      try {
        cred = await createUserWithEmailAndPassword(
          clients.auth,
          email,
          password
        );
      } catch (e) {
        if (e instanceof Error) {
          if (e.message.includes("email-already-in-use")) {
            throw new Error(
              "This email is already registered. Try signing in instead."
            );
          }
          if (e.message.includes("weak-password")) {
            throw new Error("Password is too weak. Use at least 6 characters.");
          }
          if (e.message.includes("invalid-email")) {
            throw new Error("Please enter a valid email address.");
          }
        }
        throw e instanceof Error ? e : new Error("Registration failed.");
      }

      const name = displayName.trim();
      writePendingPartnerRegistration({
        inviteCode: trimmed,
        displayName: name,
        email: cred.user.email ?? email,
      });
      // Keeps the name available if the partner finishes on another device.
      await updateProfile(cred.user, { displayName: name }).catch(() => {});

      // The invite is claimed later, in completePartnerRegistration. If sending
      // fails, the account stays so the partner can resend.
      await sendVerification(cred.user);
    },
    []
  );

  const completePartnerRegistration = useCallback(
    async (pending: PendingPartnerRegistration) => {
      const clients = getFirebaseClients();
      if (!clients) throw new Error("Firebase is not configured.");
      const current = clients.auth.currentUser;
      if (!current) {
        throw new Error("Sign in again to finish partner registration.");
      }

      await reload(current);
      if (!current.emailVerified) {
        throw new Error(
          "Email is still unverified. Open the link we sent, then try again."
        );
      }

      const idToken = await current.getIdToken(true);
      let failure: unknown = null;
      try {
        await activatePartnerAccount({
          uid: current.uid,
          email: current.email,
          displayName: pending.displayName,
          inviteCode: pending.inviteCode,
          idToken,
        });
      } catch (e) {
        failure = e;
      }

      // Read the profile even after a failure: an earlier attempt may have been
      // saved with its response lost, and a retry then reports a used invite.
      const snap = await getDoc(doc(clients.db, "users", current.uid)).catch(
        () => null
      );
      const saved = snap?.exists()
        ? mapUserProfile(snap.data(), pending.displayName)
        : null;
      if (failure && !isAffiliateRole(saved?.role)) {
        // Drop the stored code so the page asks for another one.
        if (failure instanceof InviteError) clearPendingPartnerRegistration();
        throw failure;
      }
      clearPendingPartnerRegistration();
      if (saved) setProfile(saved);
    },
    []
  );

  const resendVerificationEmail = useCallback(async () => {
    const clients = getFirebaseClients();
    if (!clients) throw new Error("Firebase is not configured.");
    const current = clients.auth.currentUser;
    if (!current) {
      throw new Error("Sign in again to resend the verification email.");
    }
    if (current.emailVerified) {
      return;
    }
    await sendVerification(current);
  }, []);

  const logout = useCallback(async () => {
    const clients = getFirebaseClients();
    if (!clients) return;
    await signOut(clients.auth);
    setProfile(null);
  }, []);

  const isAffiliate = isAffiliateRole(profile?.role);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      loading,
      configured,
      isAffiliate,
      signIn,
      signUp,
      completePartnerRegistration,
      resendVerificationEmail,
      logout,
      refreshProfile,
    }),
    [
      completePartnerRegistration,
      configured,
      isAffiliate,
      loading,
      logout,
      profile,
      refreshProfile,
      resendVerificationEmail,
      signIn,
      signUp,
      user,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }
  return ctx;
}
