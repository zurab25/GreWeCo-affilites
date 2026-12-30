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
  deleteUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type DocumentData,
} from "firebase/firestore";

import { getFirebaseClients, isFirebaseConfigured } from "@/lib/firebase";
import { isAffiliateRole } from "@/lib/partner-user";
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

const INVITE_ERR = "Invalid or expired invite code";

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
    ) => {
      const clients = getFirebaseClients();
      if (!clients) throw new Error("Firebase is not configured.");

      const trimmed = inviteCode.trim();
      if (!trimmed) {
        throw new Error("Invite code is required.");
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

      const uid = cred.user.uid;

      try {
        const idToken = await cred.user.getIdToken();
        const response = await fetch(
          `${AFFILIATES_API_BASE}/api/partner-registration`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uid,
              email: cred.user.email,
              displayName,
              inviteCode: trimmed,
              idToken,
            }),
          }
        );

        if (response.ok) {
          await refreshProfile();
          const snap = await getDoc(doc(clients.db, "users", uid));
          if (snap.exists()) {
            setProfile(mapUserProfile(snap.data(), displayName));
          }
          return;
        }

        const errorData = await response.json().catch(() => ({}));
        const errorCode = (errorData as { code?: string }).code;
        const errorMessage = (errorData as { error?: string }).error;

        // Roll back Auth user so a bad invite does not leave an orphan account
        try {
          await deleteUser(cred.user);
        } catch {
          // Best-effort cleanup
        }

        if (errorCode === "INVALID_INVITE" || errorCode === "INVITE_USED") {
          throw new Error(errorMessage || INVITE_ERR);
        }

        if (errorCode === "EMAIL_NOT_VERIFIED") {
          throw new Error(
            errorMessage ||
              "Email verification is required. Please contact your partner manager."
          );
        }

        throw new Error(
          errorMessage || "Registration failed. Please check your invite code."
        );
      } catch (e) {
        if (
          e instanceof Error &&
          (e.message.includes("invite") ||
            e.message.includes("Invite") ||
            e.message.includes("Registration failed") ||
            e.message.includes("Email verification") ||
            e.message.includes("already registered") ||
            e.message.includes("Password is too weak") ||
            e.message.includes("valid email"))
        ) {
          throw e;
        }
        // The server may have committed before the response was lost. Deleting
        // the account then would strand a registered partner and a used invite.
        const saved = await getDoc(doc(clients.db, "users", uid)).catch(
          () => null
        );
        if (saved?.exists()) {
          setProfile(mapUserProfile(saved.data(), displayName));
          return;
        }
        try {
          await deleteUser(cred.user);
        } catch {
          // Best-effort
        }
        throw e instanceof Error
          ? e
          : new Error("Registration failed. Please try again.");
      }
    },
    [refreshProfile]
  );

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
      logout,
      refreshProfile,
    }),
    [
      configured,
      isAffiliate,
      loading,
      logout,
      profile,
      signIn,
      signUp,
      user,
      refreshProfile,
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
