"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Hexagon, MessageSquare } from "lucide-react";

import { AFFILIATES_APP_HOST, DISCORD_COMMUNITY_URL } from "@/lib/branding";
import { cn } from "@/lib/utils";
import { DASHBOARD_NAV } from "@/lib/nav";

export function DashboardSidebar() {
  const pathname = usePathname();

  return (
    <aside className="glass-panel hidden min-h-screen w-64 shrink-0 flex-col border-r border-white/[0.08] lg:flex">
      <div className="flex h-16 items-center gap-2 border-b border-white/[0.06] px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#3DFF8F]/35 bg-[#3DFF8F]/12 text-[#3DFF8F] shadow-[0_0_24px_rgba(61,255,143,0.15)]">
          <Hexagon className="h-5 w-5" aria-hidden />
        </div>
        <div className="leading-tight">
          <p className="font-sans text-sm font-semibold tracking-wide text-white">GreWeCo</p>
          <p className="text-[10px] font-medium uppercase tracking-[0.25em] text-zinc-500">
            Affiliates
          </p>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-1 p-3" aria-label="Primary">
        {DASHBOARD_NAV.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/dashboard"
              ? pathname === "/dashboard"
              : href === "/brand"
                ? pathname === "/brand"
                : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition",
                active
                  ? "neon-border bg-[#3DFF8F]/12 text-white"
                  : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
              )}
            >
              <Icon className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-white/[0.06] p-4">
        <a
          href={DISCORD_COMMUNITY_URL}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            "flex items-center gap-3 rounded-lg border border-[#3DFF8F]/25 bg-[#3DFF8F]/8 px-3 py-2.5 text-sm font-medium text-zinc-100 transition",
            "hover:border-[#3DFF8F]/40 hover:bg-[#3DFF8F]/12"
          )}
        >
          <MessageSquare className="h-4 w-4 shrink-0 text-[#3DFF8F]" aria-hidden />
          Partner Discord
        </a>
        <p className="font-mono text-[10px] tracking-tight text-zinc-600">
          {AFFILIATES_APP_HOST}
        </p>
      </div>
    </aside>
  );
}
