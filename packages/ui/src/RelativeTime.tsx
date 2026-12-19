import { cn } from "./lib/cn.js";
import { formatDateTime, formatRelative } from "./lib/time.js";
import { useNow } from "./lib/use-now.js";

export interface RelativeTimeProps {
  value: string;
  /** Pass a shared clock; otherwise the component keeps its own. */
  now?: Date;
  className?: string | undefined;
}

/** "4 min ago", with the exact time on hover and for screen readers. */
export function RelativeTime({ value, now, className }: RelativeTimeProps) {
  const ownNow = useNow();
  const exact = formatDateTime(value);
  return (
    <time dateTime={value} title={exact} className={cn("num", className)}>
      {formatRelative(value, now ?? ownNow)}
    </time>
  );
}
