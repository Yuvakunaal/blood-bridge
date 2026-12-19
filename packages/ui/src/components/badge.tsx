import { cva, type VariantProps } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";
import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn.js";
import { Icon } from "../lib/icon.js";

/** Colour shows meaning only: urgent, available, low, none, info, or plain neutral. */
export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-px text-xs font-medium",
  {
    variants: {
      tone: {
        neutral: "border-line bg-surface text-muted",
        urgent: "border-urgent-line bg-urgent-bg text-urgent",
        available: "border-available-line bg-available-bg text-available",
        low: "border-low-line bg-low-bg text-low",
        none: "border-none-line bg-none-bg text-none",
        info: "border-info-line bg-info-bg text-info",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {
  icon?: LucideIcon;
}

export function Badge({ className, tone, icon, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {icon ? <Icon icon={icon} className="size-3.5" /> : null}
      {children}
    </span>
  );
}
