import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { cn } from "../lib/cn.js";
import { Icon } from "../lib/icon.js";

export interface PanelProps {
  title: string;
  icon: LucideIcon;
  /** Small badges next to the title, such as a status. */
  badges?: ReactNode;
  /** Buttons on the right of the header. */
  actions?: ReactNode;
  /** Replace the full panel on phones while its contents are empty or locked. */
  mobileSummary?: ReactNode;
  mobileExpanded?: boolean;
  children: ReactNode;
  className?: string | undefined;
  bodyClassName?: string | undefined;
  busy?: boolean;
}

/** A titled section of a screen. Plain border, no shadow: information first. */
export function Panel({
  title,
  icon,
  badges,
  actions,
  mobileSummary,
  mobileExpanded,
  children,
  className,
  bodyClassName,
  busy,
}: PanelProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      aria-busy={busy || undefined}
      className={cn("min-w-0 rounded-md border border-line bg-surface", className)}
    >
      {mobileSummary && (
        <div className="flex min-h-11 items-center gap-2 px-3 py-2 text-sm md:hidden">
          <Icon icon={icon} className="text-muted" />
          {mobileSummary}
        </div>
      )}
      <header
        className={cn(
          "flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2",
          mobileSummary && !mobileExpanded && "max-md:hidden",
        )}
      >
        <Icon icon={icon} className="text-muted" />
        <h2 tabIndex={-1} id={id} className="text-base font-semibold">
          {title}
        </h2>
        {badges}
        {actions ? (
          <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </header>
      <div
        className={cn("p-4", bodyClassName, mobileSummary && !mobileExpanded && "max-md:hidden")}
      >
        {children}
      </div>
    </section>
  );
}
