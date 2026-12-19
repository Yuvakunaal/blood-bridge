import {
  Ban,
  CircleCheck,
  CircleSlash,
  CircleX,
  Clock,
  FilePen,
  Hourglass,
  Inbox,
  KeyRound,
  Lock,
  Minus,
  OctagonExclamationPoint,
  Send,
  TimerOff,
  TriangleExclamationPoint,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import { Badge, type BadgeTone } from "./components/badge.js";

/**
 * Every status the product shows, with one icon, one tone and plain staff wording
 * (docs/design.md: small, clear badges; colour only for meaning).
 */
export const STATUSES = {
  // Stock
  available: { label: "Available", tone: "available", icon: CircleCheck },
  low: { label: "Low stock", tone: "low", icon: TriangleExclamationPoint },
  none: { label: "None", tone: "none", icon: CircleSlash },
  stale: { label: "May be out of date", tone: "low", icon: Clock },
  // Urgency
  routine: { label: "Routine", tone: "neutral", icon: Clock },
  urgent: { label: "Urgent", tone: "urgent", icon: TriangleExclamationPoint },
  emergency: { label: "Emergency", tone: "urgent", icon: OctagonExclamationPoint },
  // Assistant
  ready: { label: "Ready", tone: "available", icon: CircleCheck },
  needs_key: { label: "Needs a key", tone: "low", icon: KeyRound },
  not_loaded: { label: "Not loaded", tone: "urgent", icon: WifiOff },
  // Request
  draft: { label: "Draft", tone: "neutral", icon: FilePen },
  signed_off: { label: "Signed off", tone: "available", icon: Lock },
  // Bank contact
  not_contacted: { label: "Not contacted", tone: "none", icon: Minus },
  asked: { label: "Asked", tone: "info", icon: Send },
  answered: { label: "Offer received", tone: "available", icon: Inbox },
  no_compatible: { label: "No compatible units", tone: "none", icon: CircleSlash },
  declined: { label: "Declined", tone: "none", icon: Ban },
  unreachable: { label: "Unreachable", tone: "urgent", icon: WifiOff },
  // Holds
  pending: { label: "Awaiting bank approval", tone: "info", icon: Hourglass },
  approved: { label: "Approved", tone: "available", icon: CircleCheck },
  hold_declined: { label: "Declined by bank", tone: "urgent", icon: CircleX },
  expired: { label: "Expired", tone: "none", icon: TimerOff },
} as const satisfies Record<string, { label: string; tone: BadgeTone; icon: LucideIcon }>;

export type Status = keyof typeof STATUSES;

export interface StatusBadgeProps {
  status: Status;
  /** Replace the standard wording, such as "Offer received 4 min ago". */
  label?: string;
  className?: string | undefined;
}

/** A small badge with an icon and a text label for one status. */
export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const entry = STATUSES[status];
  return (
    <Badge tone={entry.tone} icon={entry.icon} className={className} data-status={status}>
      {label ?? entry.label}
    </Badge>
  );
}
