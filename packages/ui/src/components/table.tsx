import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "../lib/cn.js";

/*
 * Dense data tables (docs/design.md: prefer tables to cards). Numeric cells use the mono
 * font with tabular figures and align right, so counts and times line up. Thin column
 * lines between cells, none on the outer edge: the panel around the table draws that.
 */

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn("w-full border-collapse text-base", className)} {...props} />
    </div>
  );
}

export function TableHeader({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("bg-subtle", className)} {...props} />;
}

export function TableBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&>tr:last-child]:border-0", className)} {...props} />;
}

export interface TableRowProps extends HTMLAttributes<HTMLTableRowElement> {
  /** Briefly highlight the row because its data just changed. */
  changed?: boolean;
}

export function TableRow({ className, changed, ...props }: TableRowProps) {
  return (
    <tr
      className={cn(
        "border-b border-line transition-colors hover:bg-subtle",
        changed && "animate-row-changed",
        className,
      )}
      {...props}
    />
  );
}

export interface TableHeadProps extends ThHTMLAttributes<HTMLTableCellElement> {
  numeric?: boolean;
}

export function TableHead({ className, numeric, scope, ...props }: TableHeadProps) {
  return (
    <th
      scope={scope ?? "col"}
      className={cn(
        "h-8 border-r border-b border-line px-3 text-left last:border-r-0 align-middle text-xs font-medium whitespace-nowrap text-muted",
        numeric && "text-right",
        className,
      )}
      {...props}
    />
  );
}

export interface TableCellProps extends TdHTMLAttributes<HTMLTableCellElement> {
  /** Numbers, groups, units, IDs and times: mono, tabular, right-aligned. */
  numeric?: boolean;
  /** Mono and tabular, but left-aligned (blood groups, unit IDs). */
  mono?: boolean;
  /**
   * Let long text wrap, such as an explanation. Other cells stay on one line, and the
   * table scrolls sideways on narrow screens instead.
   */
  wrap?: boolean;
}

export function TableCell({ className, numeric, mono, wrap, ...props }: TableCellProps) {
  return (
    <td
      className={cn(
        "h-9 border-r border-line px-3 py-1.5 align-middle last:border-r-0",
        wrap ? "min-w-40" : "whitespace-nowrap",
        (numeric || mono) && "num",
        numeric && "text-right",
        className,
      )}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: HTMLAttributes<HTMLTableCaptionElement>) {
  return <caption className={cn("mt-2 text-sm text-muted", className)} {...props} />;
}
