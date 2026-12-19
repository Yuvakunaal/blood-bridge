import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./lib/cn.js";
import { Icon } from "./lib/icon.js";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  /** The helpful next step. */
  description: string;
  action?: ReactNode;
  className?: string | undefined;
}

/** An empty panel that says what to do next (docs/design.md, polished states). */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center gap-1.5 px-4 py-8 text-center", className)}>
      <Icon icon={icon} className="text-faint" />
      <p className="font-medium">{title}</p>
      <p className="max-w-sm text-sm text-muted">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
