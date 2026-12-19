import { ExternalLink, type LucideIcon } from "lucide-react";
import { cn } from "./lib/cn.js";
import { Icon } from "./lib/icon.js";

export interface PersonaOption {
  value: string;
  label: string;
  /** Shown instead of the label on phone-width screens, such as "Coordinator". */
  shortLabel?: string;
  icon: LucideIcon;
  /**
   * Another site where this persona works, such as a bank's staff page. The option
   * opens it in a new tab instead of switching here.
   */
  href?: string;
}

export interface PersonaSwitchProps {
  value: string;
  options: readonly PersonaOption[];
  onChange?: (value: string) => void;
  className?: string | undefined;
}

/**
 * The labelled persona switch in every top bar, so one judge can play both roles
 * (docs/blood_bridge.md, section 9.3).
 */
export function PersonaSwitch({ value, options, onChange, className }: PersonaSwitchProps) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span id="persona-switch-label" className="text-sm whitespace-nowrap text-muted">
        Viewing as
      </span>
      <div
        role="group"
        aria-labelledby="persona-switch-label"
        className="inline-flex rounded-md border border-line-strong bg-surface p-0.5"
      >
        {options.map((option) => {
          const current = option.value === value;
          const classes = cn(
            "inline-flex h-6.5 items-center gap-1.5 rounded-sm px-2.5 text-sm font-medium whitespace-nowrap transition-colors",
            current ? "bg-primary text-on-primary" : "text-muted hover:bg-hover hover:text-fg",
          );
          if (option.href && !current) {
            return (
              <a
                key={option.value}
                href={option.href}
                target="_blank"
                rel="noopener"
                className={classes}
              >
                <Icon icon={option.icon} />
                <OptionLabel option={option} />
                <Icon icon={ExternalLink} className="size-3.5" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            );
          }
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={current}
              onClick={() => (current ? undefined : onChange?.(option.value))}
              className={classes}
            >
              <Icon icon={option.icon} />
              <OptionLabel option={option} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The full label, or the short one on phone-width screens. Screen readers get the full label. */
function OptionLabel({ option }: { option: PersonaOption }) {
  if (!option.shortLabel) return <>{option.label}</>;
  return (
    <>
      <span className="hidden sm:inline">{option.label}</span>
      <span className="sm:hidden" aria-hidden="true">
        {option.shortLabel}
      </span>
      <span className="sr-only sm:hidden">{option.label}</span>
    </>
  );
}
