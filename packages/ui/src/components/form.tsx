import { ChevronDown, CircleExclamationPoint, type LucideIcon } from "lucide-react";
import type {
  InputHTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";
import { cn } from "../lib/cn.js";
import { Icon } from "../lib/icon.js";

/* Native form controls in the design system's style. Errors say what happened and what to do. */

const control =
  "h-8 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2.5 text-base text-fg placeholder:text-faint " +
  "aria-invalid:border-urgent disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted";

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-sm font-medium text-fg", className)} {...props} />;
}

/** The trailing icon of a field: select arrow, calendar or clock, all in one place. */
function TrailingIcon({ icon }: { icon: LucideIcon }) {
  return (
    <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-muted">
      <Icon icon={icon} />
    </span>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /**
   * A trailing Lucide icon, such as Calendar or Clock for date and time fields. The
   * browser's own picker button stays where the icon is, invisible, so it still opens.
   */
  icon?: LucideIcon | undefined;
}

export function Input({ className, icon, ...props }: InputProps) {
  if (!icon) return <input className={cn(control, className)} {...props} />;
  return (
    <span className="relative block">
      <input className={cn(control, "bb-picker pr-8", className)} {...props} />
      <TrailingIcon icon={icon} />
    </span>
  );
}

/** A native select with a Lucide ChevronDown, inset like the date and time icons. */
export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className="relative block">
      <select className={cn(control, "appearance-none pr-8", className)} {...props} />
      <TrailingIcon icon={ChevronDown} />
    </span>
  );
}

export function FieldHint({
  id,
  children,
  icon,
}: {
  id?: string;
  children: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <p id={id} className="flex items-start gap-1 text-sm text-muted">
      {icon ? <Icon icon={icon} className="mt-px size-3.5" /> : null}
      {children}
    </p>
  );
}

export function FieldError({ id, children }: { id?: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="flex items-start gap-1 text-sm text-urgent">
      <Icon icon={CircleExclamationPoint} className="mt-px size-3.5" />
      {children}
    </p>
  );
}

export interface SegmentedOption {
  value: string;
  label: string;
  icon?: LucideIcon;
}

export interface SegmentedRadioProps {
  legend: string;
  options: readonly SegmentedOption[];
  /** Spread onto every radio input, such as react-hook-form's register("urgency"). */
  inputProps: InputHTMLAttributes<HTMLInputElement> & { name: string };
  invalid?: boolean;
  describedBy?: string;
  className?: string | undefined;
}

/** A row of radio buttons that look like a segmented control. */
export function SegmentedRadio({
  legend,
  options,
  inputProps,
  invalid,
  describedBy,
  className,
}: SegmentedRadioProps) {
  return (
    <fieldset
      className={cn("flex min-w-0 flex-col gap-1", className)}
      aria-describedby={describedBy}
    >
      <legend className="mb-1 text-sm font-medium text-fg">{legend}</legend>
      <div
        className={cn(
          // 1 + 2 + 26 + 2 + 1 = 32 px: the same height as every input.
          "inline-flex w-fit flex-wrap rounded-md border bg-surface p-0.5",
          invalid ? "border-urgent" : "border-line-strong",
        )}
      >
        {options.map((option) => (
          <label
            key={option.value}
            className="inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-sm font-medium text-muted has-checked:bg-primary has-checked:text-on-primary has-disabled:cursor-not-allowed has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              value={option.value}
              className="sr-only"
              aria-invalid={invalid || undefined}
              {...inputProps}
            />
            {option.icon ? <Icon icon={option.icon} /> : null}
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
