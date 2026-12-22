import { formatGroup } from "@bb/blood-rules";
import { pressedByPerson } from "../activation.js";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FieldError,
  FieldHint,
  Label,
  Panel,
  RelativeTime,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatClock,
  formatDate,
  toast,
  useNow,
  type Status,
} from "@bb/ui";
import { CircleCheck, CircleX, History, Inbox, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useId, useState, type FormEvent, type MouseEvent } from "react";
import { useStore } from "zustand";
import type { ApiHold } from "../bank/api.js";
import { bank } from "../bank.js";
import { BANK, DESK } from "../sites.js";

const unitsText = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

/** "Sat 19 Dec, 23:00" in this browser's zone. */
function when(iso: string) {
  return `${formatDate(iso).replace(/ \d{4}$/, "")}, ${formatClock(iso)}`;
}

const DECIDED: Record<Exclude<ApiHold["status"], "pending">, { status: Status; label: string }> = {
  approved: { status: "approved", label: "Approved" },
  rejected: { status: "hold_declined", label: "Rejected" },
  expired: { status: "expired", label: "Expired" },
};

/** Reasons staff often give. They can type their own. */
const REASONS = [
  "Units reserved for another patient.",
  "Stock count is being checked.",
  "We can't deliver by the needed-by time.",
];

/**
 * Holds waiting for staff approval. Approve takes the units out of stock in one step on the
 * server; Reject frees them with a reason. Only approval changes the stock.
 */
export function HoldsInbox() {
  const { pending, recent, rows, holdsError } = useStore(bank.store);
  const now = useNow();
  const [approving, setApproving] = useState<ApiHold | null>(null);
  const [rejecting, setRejecting] = useState<ApiHold | null>(null);
  const closeApprove = useCallback(() => setApproving(null), []);
  const closeReject = useCallback(() => setRejecting(null), []);
  const rejectInstead = useCallback((hold: ApiHold) => {
    setApproving(null);
    setRejecting(hold);
  }, []);
  const inStock = (hold: ApiHold) => rows.find((r) => r.group === hold.group);

  return (
    <Panel
      title="Holds waiting for approval"
      icon={Inbox}
      badges={
        pending.length ? (
          <Badge tone="info" className="num">
            {pending.length}
          </Badge>
        ) : null
      }
      bodyClassName="p-0"
    >
      {holdsError ? (
        <p
          role="alert"
          className="border-b border-line bg-urgent-bg px-4 py-2.5 text-sm text-urgent"
        >
          {holdsError}
        </p>
      ) : null}
      {pending.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No holds waiting"
          description={`When ${DESK.name} reserves units here, the hold appears for you to approve or reject. Units leave stock only when you approve.`}
        />
      ) : (
        <Table aria-label="Pending holds">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Reference</TableHead>
              <TableHead>Group</TableHead>
              <TableHead numeric>Units</TableHead>
              <TableHead>Needed by</TableHead>
              <TableHead>Request</TableHead>
              <TableHead>Received</TableHead>
              <TableHead className="relative">
                <span className="sr-only">Decision</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pending.map((hold) => {
              const row = inStock(hold);
              const short = row !== undefined && row.units < hold.units;
              return (
                <TableRow key={hold.reference}>
                  <TableCell mono className="font-semibold whitespace-nowrap">
                    {hold.reference}
                  </TableCell>
                  <TableCell mono className="text-lg font-semibold">
                    {formatGroup(hold.group)}
                  </TableCell>
                  <TableCell numeric className="font-semibold">
                    {hold.units}
                    {short ? (
                      <Badge tone="low" className="ml-2" icon={TriangleAlert}>
                        Only {row.units} in stock
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="num whitespace-nowrap">{when(hold.neededBy)}</TableCell>
                  <TableCell mono className="whitespace-nowrap">
                    {hold.requestRef}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <RelativeTime value={hold.createdAt} now={now} />
                  </TableCell>
                  <TableCell>
                    <span className="flex justify-end gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        icon={CircleCheck}
                        onClick={(event) => pressedByPerson(event) && setApproving(hold)}
                        aria-label={`Approve ${hold.reference}`}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        icon={CircleX}
                        onClick={(event) => pressedByPerson(event) && setRejecting(hold)}
                        aria-label={`Reject ${hold.reference}`}
                      >
                        Reject
                      </Button>
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {recent.length ? (
        <div className="border-t border-line px-4 py-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium text-muted">
            <History className="size-3.5" aria-hidden="true" />
            Recent decisions
          </h3>
          <ul className="flex flex-col gap-1.5" aria-label="Recent decisions">
            {recent.slice(0, 5).map((hold) => {
              const decided = DECIDED[hold.status as keyof typeof DECIDED];
              return (
                <li
                  key={hold.reference}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
                >
                  <span className="num font-medium">{hold.reference}</span>
                  <span className="num">
                    {unitsText(hold.units)} {formatGroup(hold.group)}
                  </span>
                  <StatusBadge status={decided.status} label={decided.label} />
                  {hold.reason ? <span className="text-muted">{hold.reason}</span> : null}
                  {hold.decidedAt ? (
                    <span className="text-muted">
                      <RelativeTime value={hold.decidedAt} now={now} />
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      <ApproveDialog hold={approving} onClose={closeApprove} onReject={rejectInstead} />
      <RejectDialog hold={rejecting} onClose={closeReject} />
    </Panel>
  );
}

/**
 * Another tab, or the clock, can decide a hold while its dialog is open here. Close the
 * dialog and say what happened, unless this dialog is the one deciding.
 */
function useStillPending(hold: ApiHold, deciding: boolean, onClose: () => void) {
  const decided = useStore(
    bank.store,
    (s) => !s.pending.some((h) => h.reference === hold.reference),
  );
  useEffect(() => {
    if (!decided || deciding) return;
    const now = bank.store.getState().recent.find((h) => h.reference === hold.reference);
    toast.info(
      now && now.status !== "pending"
        ? `Hold ${hold.reference} is already ${now.status}`
        : `Hold ${hold.reference} is no longer waiting`,
      { description: "The dialog closed because this hold is no longer waiting for a decision." },
    );
    onClose();
  }, [decided, deciding, hold.reference, onClose]);
}

interface ApproveProps {
  onClose: () => void;
  /** Reject this hold instead, offered when stock can't cover it. */
  onReject: (hold: ApiHold) => void;
}

function ApproveDialog({ hold, ...props }: ApproveProps & { hold: ApiHold | null }) {
  if (!hold) return null;
  return <ApproveForm key={hold.reference} hold={hold} {...props} />;
}

function ApproveForm({ hold, onClose, onReject }: ApproveProps & { hold: ApiHold }) {
  const id = useId();
  const row = useStore(bank.store, (s) => s.rows.find((r) => r.group === hold.group));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const group = formatGroup(hold.group);
  const ids = row?.unitIds.slice(0, hold.units) ?? [];
  // The server refuses this approval too. The row is live, so new stock enables Approve.
  const short = row !== undefined && row.units < hold.units;
  useStillPending(hold, saving, onClose);

  const approve = async () => {
    setSaving(true);
    const approved = await bank.approveHold(hold.reference);
    setSaving(false);
    if (!approved.ok) {
      setError(approved.reason);
      return;
    }
    const left = approved.stock.rows.find((r) => r.group === hold.group)?.units ?? 0;
    toast.success(`Hold ${hold.reference} approved`, {
      description: `${unitsText(hold.units)} of ${group} left stock (${approved.hold.unitIds.join(", ")}). ${group} now ${left}.`,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={`${id}-description`}>
        <DialogHeader>
          <DialogTitle>Approve hold {hold.reference}?</DialogTitle>
          <DialogDescription id={`${id}-description`}>
            {short ? (
              <>
                {BANK.shortName} doesn&apos;t have enough {group} for {DESK.name} request{" "}
                {hold.requestRef}. Reject the hold, or keep it pending and update the stock.
              </>
            ) : (
              <>
                {unitsText(hold.units)} of {group} {hold.units === 1 ? "leaves" : "leave"}{" "}
                {BANK.shortName}&apos;s stock now and {hold.units === 1 ? "is" : "are"} held for{" "}
                {DESK.name} request {hold.requestRef}. This can&apos;t be undone here.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 rounded-md border border-line bg-subtle px-4 py-3">
          <dt className="text-muted">Group</dt>
          <dd className="num text-lg font-semibold">{group}</dd>
          <dt className="text-muted">Stock</dt>
          <dd id={`${id}-stock`} className="num">
            {!row ? (
              "Not loaded"
            ) : short ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-low">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                {row.units ? `Only ${row.units}` : "None"} in stock, {hold.units} needed
              </span>
            ) : (
              `${row.units} → ${row.units - hold.units}`
            )}
          </dd>
          {short ? null : (
            <>
              <dt className="text-muted">Units released</dt>
              <dd className="num text-sm">{ids.length ? ids.join(", ") : "None"}</dd>
            </>
          )}
          <dt className="text-muted">Needed by</dt>
          <dd className="num">{when(hold.neededBy)}</dd>
        </dl>
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button onClick={onClose}>Keep pending</Button>
          {short ? (
            <Button
              variant="danger"
              icon={CircleX}
              disabled={saving}
              onClick={(event) => pressedByPerson(event) && onReject(hold)}
            >
              Reject instead
            </Button>
          ) : null}
          <Button
            variant="primary"
            icon={CircleCheck}
            disabled={saving || short}
            aria-describedby={short ? `${id}-stock` : undefined}
            onClick={(event) => {
              // Only a person's own press approves, never a script's click().
              if (pressedByPerson(event)) void approve();
            }}
          >
            {saving ? "Approving…" : "Approve hold"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ hold, onClose }: { hold: ApiHold | null; onClose: () => void }) {
  if (!hold) return null;
  return <RejectForm key={hold.reference} hold={hold} onClose={onClose} />;
}

function RejectForm({ hold, onClose }: { hold: ApiHold; onClose: () => void }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const group = formatGroup(hold.group);
  useStillPending(hold, saving, onClose);

  // Only a press of the Reject hold button rejects. A form submit can't decide: the
  // browser fires requestSubmit()'s submit event itself, so it looks trusted, and the
  // page may still have the user activation of a press moments earlier.
  const reject = async (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (!pressedByPerson(event)) return;
    if (reason.trim().length < 3) {
      setError(`Give ${DESK.name} a reason, such as "${REASONS[0]}"`);
      return;
    }
    setSaving(true);
    const rejected = await bank.rejectHold(hold.reference, reason.trim());
    setSaving(false);
    if (!rejected.ok) {
      setError(rejected.reason);
      return;
    }
    toast.success(`Hold ${hold.reference} rejected`, {
      description: `${unitsText(hold.units)} of ${group} ${hold.units === 1 ? "is" : "are"} free again. Stock is unchanged.`,
    });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={`${id}-description`}>
        <DialogHeader>
          <DialogTitle>Reject hold {hold.reference}?</DialogTitle>
          <DialogDescription id={`${id}-description`}>
            The {unitsText(hold.units)} of {group} {hold.units === 1 ? "is" : "are"} freed and stock
            is unchanged. {DESK.name} sees your reason when it checks the hold.
          </DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          onSubmit={(e: FormEvent) => e.preventDefault()}
          className="flex flex-col gap-1.5"
          noValidate
        >
          <Label htmlFor={`${id}-reason`}>Reason</Label>
          <textarea
            id={`${id}-reason`}
            rows={2}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
            className="w-full min-w-0 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-base text-fg placeholder:text-faint aria-invalid:border-urgent"
          />
          {error ? (
            <FieldError id={`${id}-error`}>{error}</FieldError>
          ) : (
            <FieldHint id={`${id}-hint`}>Short and plain. No patient details.</FieldHint>
          )}
          <div className="mt-1 flex flex-wrap gap-1.5" aria-label="Common reasons">
            {REASONS.map((r) => (
              <Button key={r} size="sm" variant="ghost" onClick={() => setReason(r)}>
                {r}
              </Button>
            ))}
          </div>
        </form>
        <DialogFooter>
          <Button onClick={onClose}>Keep pending</Button>
          <Button
            variant="danger"
            icon={CircleX}
            type="button"
            onClick={(event) => void reject(event)}
            form={`${id}-form`}
            disabled={saving}
          >
            {saving ? "Rejecting…" : "Reject hold"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
