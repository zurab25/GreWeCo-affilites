"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Eye, DollarSign, MousePointerClick } from "lucide-react";

import { StatCard } from "@/components/shared/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/context/AuthContext";
import { getFirebaseClients } from "@/lib/firebase";
import {
  conversionsLabel,
  earningsLabel,
  fetchPartnerPerformance,
} from "@/lib/partner-performance";

function formatUsd(n: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function OverviewSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-28 animate-pulse rounded-xl border border-white/10 bg-white/5"
        />
      ))}
    </div>
  );
}

export default function DashboardOverviewPage() {
  const { profile, user, loading: authLoading } = useAuth();
  const uid = user?.uid;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clicks, setClicks] = useState(0);
  const [conversions, setConversions] = useState(0);
  const [earningsUsd, setEarningsUsd] = useState(0);
  const [reversals, setReversals] = useState(0);
  const [reviewUsd, setReviewUsd] = useState(0);

  const load = useCallback(async () => {
    if (!uid) return;
    const clients = getFirebaseClients();
    if (!clients) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const performance = await fetchPartnerPerformance(clients.db, uid);
      setClicks(performance.clicks);
      setConversions(performance.conversions);
      setEarningsUsd(performance.earningsUsd);
      setReversals(performance.reversals);
      setReviewUsd(performance.underReviewUsd);
    } catch (e) {
      console.error(e);
      setError(
        e instanceof Error ? e.message : "Failed to load partner performance."
      );
      setClicks(0);
      setConversions(0);
      setEarningsUsd(0);
      setReversals(0);
      setReviewUsd(0);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    queueMicrotask(() => {
      void load();
    });
  }, [uid, load]);

  return (
    <div className="relative z-[1] mx-auto flex max-w-6xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium uppercase tracking-[0.3em] text-zinc-500">
          Welcome back
        </p>
        <h2 className="text-2xl font-semibold tracking-tight text-white md:text-3xl">
          {profile?.displayName ?? user?.displayName ?? "Partner"}{" "}
          <span className="text-zinc-500">·</span>{" "}
          <span className="text-zinc-400">GreWeCo command</span>
        </h2>
        <p className="max-w-2xl text-sm leading-relaxed text-zinc-500">
          All-time performance for your arena.grew.eco referrals. These totals match
          the Links and Earnings pages.
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          {error}
        </p>
      ) : null}

      {loading || authLoading ? (
        <OverviewSkeleton />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Referral clicks"
            value={clicks.toLocaleString()}
            delta="All-time"
            icon={MousePointerClick}
          />
          <StatCard
            label="Conversions"
            value={conversions.toLocaleString()}
            delta={conversionsLabel(reversals)}
            icon={Eye}
          />
          <StatCard
            label="Est. earnings"
            value={formatUsd(earningsUsd)}
            delta={earningsLabel(reviewUsd)}
            icon={DollarSign}
          />
          <StatCard
            label="Referral ID"
            value={profile?.referralId ?? "—"}
            delta="Embedded in Arena & grew.eco attribution links"
            icon={ArrowUpRight}
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="border-white/10 lg:col-span-2">
          <CardHeader>
            <CardTitle>Next steps</CardTitle>
            <CardDescription>
              Ship your first tracked link, share assets from Resources, and climb the leaderboard.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Link
              href="/dashboard/links"
              className={buttonVariants("primary", "flex-1 text-center")}
            >
              Open link studio
            </Link>
            <Link
              href="/dashboard/resources"
              className={buttonVariants("secondary", "flex-1 text-center")}
            >
              Browse assets
            </Link>
          </CardContent>
        </Card>
        <Card className="border-[#3DFF8F]/15 bg-gradient-to-br from-[#3DFF8F]/8 to-transparent">
          <CardHeader>
            <CardTitle className="text-base">Compliance</CardTitle>
            <CardDescription>
              Always disclose affiliate relationships and follow grew.eco brand guidelines in your
              territory.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    </div>
  );
}
