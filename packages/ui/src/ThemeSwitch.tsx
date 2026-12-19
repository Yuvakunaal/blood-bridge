import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { Tooltip } from "./components/tooltip.js";
import { cn } from "./lib/cn.js";
import { Icon } from "./lib/icon.js";
import { useTheme, type ThemeChoice } from "./lib/theme.js";

const OPTIONS: ReadonlyArray<{ value: ThemeChoice; label: string; icon: LucideIcon }> = [
  { value: "light", label: "Light theme", icon: Sun },
  { value: "dark", label: "Dark theme", icon: Moon },
  { value: "system", label: "Match device theme", icon: Monitor },
];

/** Light, dark or the device's theme: three icon buttons, each named and with a tooltip. */
export function ThemeSwitch({ className }: { className?: string | undefined }) {
  const [choice, choose] = useTheme();
  return (
    <div
      role="group"
      aria-label="Theme"
      className={cn("inline-flex rounded-md border border-line-strong bg-surface p-0.5", className)}
    >
      {OPTIONS.map((option) => {
        const current = option.value === choice;
        return (
          <Tooltip key={option.value} content={option.label} side="bottom">
            <button
              type="button"
              aria-label={option.label}
              aria-pressed={current}
              onClick={() => (current ? undefined : choose(option.value))}
              className={cn(
                "inline-flex size-6.5 items-center justify-center rounded-sm transition-colors",
                current
                  ? "bg-subtle text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
                  : "text-muted hover:bg-hover hover:text-fg",
              )}
            >
              <Icon icon={option.icon} className="size-3.5" />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
