import { formatGroup } from "@bb/blood-rules";
import {
  Button,
  Panel,
  RelativeTime,
  StatusBadge,
  formatDateTime,
  useNow,
  type Status,
} from "@bb/ui";
import { Hand, MessageSquare } from "lucide-react";
import { useStore } from "zustand";
import { chatActivity, sendAsVisitor } from "@bb/agent-kit";
import { BANKS } from "../sites.js";
import { desk, remainingUnits, type DeskHold } from "../desk/store.js";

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
  const state = useStore(desk.store);
  const active = useStore(chatActivity, (s) => s.active);
  if (!state.holds.length && !state.uncertain) return null;
  const remaining = remainingUnits(state);
  return (
    <>
      {state.uncertain ? (
        <Panel title="Confirmation unresolved" icon={Hand}>
          <p>
            Check {BANKS.find((b) => b.id === state.uncertain?.bankId)?.shortName} before reserving
            again.
          </p>
          <Button disabled={active} onClick={() => sendAsVisitor("Check hold status")}>
            Check hold status
          </Button>
        </Panel>
      ) : (
        <p className="text-sm font-medium">
          {remaining} {remaining === 1 ? "unit" : "units"} still needed after pending and approved
          holds.
        </p>
      )}
      {state.holds.map((h) => (
        <HoldCard key={h.bankId} hold={h} active={active} />
      ))}
    </>
  );
}
function HoldCard({ hold, active }: { hold: DeskHold; active: boolean }) {
  const reference = useStore(desk.store, (s) => s.reference);
  const now = useNow();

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
      <Button
        size="sm"
        variant="secondary"
        className="mt-3"
        disabled={active}
        onClick={() => sendAsVisitor("Check hold status at " + bank)}
      >
        Check {bank} hold status
      </Button>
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
