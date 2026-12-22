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
import { Hand, Hourglass, MessageSquare } from "lucide-react";
import { useState } from "react";
import { useStore } from "zustand";
import { chatActivity, sendAsVisitor } from "@bb/agent-kit";
import { BANKS } from "../sites.js";
import { checkOpenConfirmation, useConfirmation } from "../desk/confirmation.js";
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
  const state = useStore(desk.store);
  const active = useStore(chatActivity, (s) => s.active);
  const confirmation = useConfirmation();
  if (!state.holds.length && !state.uncertain) return null;
  const bank = BANKS.find((b) => b.id === state.uncertain?.bankId)?.shortName;
  return (
    <>
      {confirmation === "waiting" ? (
        <WaitingPanel bank={bank ?? "the bank"} />
      ) : confirmation === "unresolved" ? (
        <Panel title="Confirmation unresolved" icon={Hand}>
          <p className="mb-3 text-sm">
            {bank}&apos;s window closed without an answer, so the hold may or may not be saved.
            Check {bank} before reserving again.
          </p>
          <Button disabled={active} onClick={() => sendAsVisitor("Check hold status")}>
            Check hold status
          </Button>
        </Panel>
      ) : null}
      {state.holds.map((h) => (
        <HoldCard key={h.bankId} hold={h} active={active} />
      ))}
    </>
  );
}

/** The bank's window is open: nothing is wrong, the coordinator's answer is awaited. */
function WaitingPanel({ bank }: { bank: string }) {
  const [found, setFound] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  return (
    <Panel
      title="Waiting for your confirmation"
      icon={Hourglass}
      badges={<StatusBadge status="pending" label={`Your answer at ${bank}`} />}
    >
      <p className="mb-3 text-sm">
        Open {bank}&apos;s window from the chat, then select Confirm hold or Cancel there. Nothing
        is held until you confirm.
      </p>
      <Button
        disabled={checking}
        onClick={() => {
          setChecking(true);
          void checkOpenConfirmation().then((text) => {
            setFound(text);
            setChecking(false);
          });
        }}
      >
        {checking ? "Checking…" : "Check hold status"}
      </Button>
      <p role="status" className="mt-3 text-sm text-muted empty:hidden">
        {found}
      </p>
    </Panel>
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
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 text-sm md:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)] md:gap-x-6 [&>dd]:text-right [&>dd]:tabular-nums [&>dd]:wrap-anywhere">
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
          Nothing leaves {bank}&apos;s stock until its staff approve. While this page is open it
          checks for their decision every 15 seconds.
        </p>
      ) : null}
    </Panel>
  );
}
