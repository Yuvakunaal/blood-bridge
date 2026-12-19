import { formatGroup } from "@bb/blood-rules";
import { Panel, RelativeTime, StatusBadge, formatDateTime, useNow, type Status } from "@bb/ui";
import { Hand, MessageSquare } from "lucide-react";
import { useStore } from "zustand";
import { desk, type DeskHold } from "../desk/store.js";

const BADGE: Record<DeskHold["status"], (bank: string) => { status: Status; label: string }> = {
  pending: (bank) => ({ status: "pending", label: `Waiting for ${bank} staff` }),
  approved: (bank) => ({ status: "approved", label: `Approved by ${bank}` }),
  rejected: (bank) => ({ status: "hold_declined", label: `Rejected by ${bank}` }),
  expired: () => ({ status: "expired", label: "Expired" }),
};

/** "Northgate Blood Centre" -> "Northgate". */
const short = (name: string) => name.replace(/ (?:Blood Centre|Blood Bank)$/, "");

/**
 * The hold for this request, as the bank's own receipts reported it. The coordinator
 * confirmed it in the bank's window; only the bank's staff approve it.
 */
export function HoldPanel() {
  const hold = useStore(desk.store, (s) => s.hold);
  const reference = useStore(desk.store, (s) => s.reference);
  const now = useNow();
  if (!hold) return null;
  const bank = short(hold.bankName);
  const badge = BADGE[hold.status](bank);
  return (
    <Panel
      title={`Hold at ${hold.bankName}`}
      icon={Hand}
      badges={
        <StatusBadge
          status={badge.status}
          label={
            hold.lines &&
            hold.status === "approved" &&
            hold.lines.some((l) => l.status !== "approved")
              ? "Partially approved"
              : badge.label
          }
        />
      }
    >
      <dl className="grid grid-cols-[max-content_1fr] items-baseline gap-x-6 gap-y-1.5 text-sm">
        <dt className="text-muted">Hold reference</dt>
        <dd className="num font-semibold">{hold.reference}</dd>
        <dt className="text-muted">Units</dt>
        <dd className="num">
          {hold.lines ? (
            hold.lines.map((l) => (
              <div key={l.reference}>
                {l.units} {formatGroup(l.group)} · {l.reference} · {l.status}
              </div>
            ))
          ) : (
            <>
              {hold.units} {formatGroup(hold.group)}
            </>
          )}
        </dd>
        <dt className="text-muted">Needed by</dt>
        <dd className="num">{formatDateTime(hold.neededBy)}</dd>
        {reference ? (
          <>
            <dt className="text-muted">Request</dt>
            <dd className="num">{reference}</dd>
          </>
        ) : null}
        {hold.reason ? (
          <>
            <dt className="text-muted">Reason</dt>
            <dd>{hold.reason}</dd>
          </>
        ) : null}
        <dt className="text-muted">Placed</dt>
        <dd>
          <RelativeTime value={hold.placedAt} now={now} />
        </dd>
        <dt className="text-muted">Last checked</dt>
        <dd>
          <RelativeTime value={hold.checkedAt} now={now} />
        </dd>
      </dl>
      {hold.status === "pending" ? (
        <p className="mt-3 flex items-start gap-1.5 text-sm text-muted">
          <MessageSquare className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Nothing leaves {bank}&apos;s stock until its staff approve. Use Check hold status in the
          assistant to ask {bank} again.
        </p>
      ) : null}
    </Panel>
  );
}
