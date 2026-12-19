import { FlaskConical } from "lucide-react";
import { cn } from "./lib/cn.js";
import { Icon } from "./lib/icon.js";

export const SAMPLE_DATA_TEXT = "Sample data. Not for clinical use.";

/** The notice every page shows (docs/design.md, Data). */
export function SampleDataNotice({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border border-low-line bg-low-bg px-2 py-0.5 text-sm font-medium text-low",
        className,
      )}
    >
      <Icon icon={FlaskConical} />
      {SAMPLE_DATA_TEXT}
    </p>
  );
}
