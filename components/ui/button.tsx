import { forwardRef, type ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-[#3DFF8F] text-[#050508] font-semibold neon-border shadow-[0_0_28px_rgba(61,255,143,0.28)] hover:bg-[#5dffA3] focus-visible:ring-[#3DFF8F]/70",
  secondary:
    "glass-panel border-white/[0.1] text-zinc-100 hover:bg-white/[0.07] focus-visible:ring-[#3DFF8F]/40",
  ghost:
    "text-zinc-300 hover:bg-white/[0.06] hover:text-white focus-visible:ring-white/25",
  danger:
    "bg-red-500/15 text-red-200 border border-red-500/35 hover:bg-red-500/[0.22] focus-visible:ring-red-400/45",
};

const base =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm tracking-tight transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050508] disabled:pointer-events-none disabled:opacity-45";

export function buttonVariants(
  variant: ButtonVariant = "primary",
  className?: string
) {
  return cn(base, variants[variant], className);
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
  }
>(function Button(
  { className, variant = "primary", disabled, type = "button", ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      className={buttonVariants(variant, className)}
      {...props}
    />
  );
});
