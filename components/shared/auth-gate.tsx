"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { CONTACT_EMAIL } from "@/lib/branding";
import { readPendingPartnerRegistration } from "@/lib/pending-registration";

function PageLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-[rgba(61,255,143,0.3)] border-t-[#3DFF8F]" />
      <p className="mt-4 text-sm text-zinc-500">Loading workspace…</p>
    </div>
  );
}

function FirebaseSetup() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6 text-center">
      <p className="text-sm font-medium text-white">Firebase is not configured</p>
      <p className="mt-2 max-w-md text-xs leading-relaxed text-zinc-500">
        Copy{" "}
        <code className="rounded bg-white/10 px-1.5 py-0.5 text-[#3DFF8F]/90">
          env.local.example
        </code>{" "}
        to{" "}
        <code className="rounded bg-white/10 px-1.5 py-0.5 text-[#3DFF8F]/90">
          .env.local
        </code>{" "}
        and add your GreWeCo Firebase project keys. Restart the dev server after
        saving.
      </p>
    </div>
  );
}

function NotAffiliateNotice() {
  const { logout, profile, user } = useAuth();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#050508] px-6 text-center">
      <p className="text-lg font-semibold text-white">Partner access required</p>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-zinc-400">
        This dashboard opens only for accounts with role{" "}
        <code className="font-mono text-[#3DFF8F]">affiliate</code>
        {profile?.role ? (
          <>
            . Your current role is{" "}
            <code className="font-mono text-zinc-300">{profile.role}</code>
          </>
        ) : (
          ". No affiliate profile was found for this account"
        )}
        .
      </p>
      <p className="mt-2 max-w-md text-xs text-zinc-500">
        Signed in as {user?.email ?? "unknown"}. Need access? Contact{" "}
        <a
          className="text-[#3DFF8F] underline-offset-2 hover:underline"
          href={`mailto:${CONTACT_EMAIL}`}
        >
          {CONTACT_EMAIL}
        </a>
        .
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button type="button" variant="secondary" onClick={() => void logout()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

export function DashboardAuthGate({ children }: { children: ReactNode }) {
  const { user, loading, configured, isAffiliate } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && configured && !user) {
      router.replace("/login");
      return;
    }
    if (
      !loading &&
      configured &&
      user &&
      !isAffiliate &&
      (!user.emailVerified || readPendingPartnerRegistration())
    ) {
      router.replace("/register");
    }
  }, [configured, isAffiliate, loading, router, user]);

  if (!configured) return <FirebaseSetup />;
  if (loading) return <PageLoader />;
  if (!user) return <PageLoader />;
  // Finish email verification / invite claim on /register before blocking.
  if (
    !isAffiliate &&
    (!user.emailVerified || readPendingPartnerRegistration())
  ) {
    return <PageLoader />;
  }
  // Wait for profile load; then require affiliate role
  if (!isAffiliate) {
    // profile null = Auth user without users/{uid} affiliate doc
    return <NotAffiliateNotice />;
  }

  return <>{children}</>;
}
