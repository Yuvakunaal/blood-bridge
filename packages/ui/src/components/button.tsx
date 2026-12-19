import { cva, type VariantProps } from "class-variance-authority";
import type { LucideIcon } from "lucide-react";
import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn.js";
import { Icon } from "../lib/icon.js";
import { Tooltip } from "./tooltip.js";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors disabled:opacity-50",
  {
    variants: {
      variant: {
        /* The one main action of a screen. */
        primary:
          "bg-primary text-on-primary hover:not-disabled:bg-primary-hover active:not-disabled:brightness-90",
        secondary:
          "border border-line-strong bg-surface text-fg hover:not-disabled:border-faint hover:not-disabled:bg-hover active:not-disabled:bg-line",
        ghost: "text-fg hover:not-disabled:bg-hover active:not-disabled:bg-line",
        /* Only for actions that refuse, decline or remove. */
        danger:
          "border border-urgent-line bg-surface text-urgent hover:not-disabled:bg-urgent-bg active:not-disabled:bg-urgent-line",
      },
      size: {
        sm: "h-7 px-2.5 text-sm",
        md: "h-8 px-3 text-base",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Shown before the label at the shared icon size. */
  icon?: LucideIcon;
  /** Render the child element (such as a link) with the button's styles. */
  asChild?: boolean;
  children?: ReactNode;
}

/** A button with an optional leading icon. Every action button has a text label. */
export function Button({
  className,
  variant,
  size,
  icon,
  asChild = false,
  type,
  children,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button type={type ?? "button"} className={classes} {...props}>
      {icon ? <Icon icon={icon} /> : null}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "aria-label"
> {
  icon: LucideIcon;
  /** Required: read by screen readers and shown as a tooltip. */
  label: string;
  variant?: VariantProps<typeof buttonVariants>["variant"];
}

/** An icon-only button. It always has a label, given as aria-label and a tooltip. */
export function IconButton({
  icon,
  label,
  variant = "ghost",
  className,
  type,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label}>
      <button
        type={type ?? "button"}
        aria-label={label}
        className={cn(buttonVariants({ variant, size: "icon" }), className)}
        {...props}
      >
        <Icon icon={icon} />
      </button>
    </Tooltip>
  );
}
