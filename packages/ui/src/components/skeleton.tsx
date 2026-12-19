import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn.js";

/**
 * A loading placeholder. It stays still: docs/design.md rules out pulsing and looping
 * animations. The container that is loading should set aria-busy="true".
 */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn("rounded-sm bg-line", className)} {...props} />;
}
