import { CircleCheck, CircleExclamationPoint, Info, TriangleExclamationPoint } from "lucide-react";
import { Toaster as Sonner, toast } from "sonner";
import { Icon } from "../lib/icon.js";

export { toast };

/** Space at the bottom of every page, so the last rows can always scroll clear of a toast. */
export const TOAST_CLEARANCE = "pb-28";

/**
 * Success confirmations, alerts and errors (Sonner), in the design system's colours.
 * Always in the bottom-right corner, at most two at a time, away from the top bar and the
 * main action. Pages add TOAST_CLEARANCE so a toast never has to cover their last rows.
 */
export function Toaster() {
  return (
    <Sonner
      position="bottom-right"
      offset={16}
      mobileOffset={{ bottom: 12, right: 12, left: 12 }}
      visibleToasts={2}
      gap={8}
      closeButton
      duration={5000}
      icons={{
        success: <Icon icon={CircleCheck} className="text-available" />,
        error: <Icon icon={CircleExclamationPoint} className="text-urgent" />,
        warning: <Icon icon={TriangleExclamationPoint} className="text-low" />,
        info: <Icon icon={Info} className="text-info" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "flex w-80 items-start gap-2 rounded-md border border-line bg-surface p-3 text-base text-fg shadow-dialog",
          title: "font-medium",
          description: "text-sm text-muted",
          closeButton: "text-muted hover:text-fg",
          actionButton: "rounded-md bg-primary px-2 py-1 text-sm text-on-primary",
        },
      }}
    />
  );
}
