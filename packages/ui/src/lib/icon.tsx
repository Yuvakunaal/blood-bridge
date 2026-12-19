import type { LucideIcon } from "lucide-react";
import { cn } from "./cn.js";

/** One size and one stroke for every icon on every screen (docs/design.md, Icons). */
export const ICON_SIZE = 16;
export const ICON_STROKE = 1.75;

export interface IconProps {
  icon: LucideIcon;
  className?: string | undefined;
}

/**
 * A Lucide icon at the shared size and stroke. Icons support text and never replace it,
 * so the icon itself is hidden from screen readers: the text next to it, or the
 * aria-label of an icon-only button, names it.
 */
export function Icon({ icon: Glyph, className }: IconProps) {
  return (
    <Glyph
      size={ICON_SIZE}
      strokeWidth={ICON_STROKE}
      aria-hidden="true"
      focusable="false"
      className={cn("shrink-0", className)}
    />
  );
}
