import type { BankAllocation } from "@bb/blood-rules";
import { Icon } from "@bb/ui";
import { comparison } from "../desk/comparison.js";
import { CircleCheck, ChartNoAxesColumn } from "lucide-react";
import { useStore } from "zustand";
import { desk, remainingUnits, type DeskHold } from "../desk/store.js";
import { BANKS } from "../sites.js";

type Leg = Pick<BankAllocation, "bankId" | "units">;

// A receipt with multiple lines includes its root. Count each reference once,
// never the aggregate as well. A replacement receipt supersedes the older one.
export function allocationRows(holds: DeskHold[], plan: Leg[]) {
  const latest = new Map(holds.map((h) => [h.bankId, h]));
  return BANKS.flatMap((bank) => {
    const hold = latest.get(bank.id);
    const lines = new Map(
      (hold?.lines ?? (hold ? [hold] : [])).map((line) => [line.reference, line]),
    );
    let approved = 0;
    let pending = 0;
    for (const line of lines.values()) {
      if (line.status === "approved") approved += line.units;
      if (line.status === "pending") pending += line.units;
    }
    const proposed =
      approved || pending ? 0 : (plan.find((leg) => leg.bankId === bank.id)?.units ?? 0);
    return hold || proposed ? [{ bank, approved, pending, proposed }] : [];
  });
}

// Pending units have a separate, striped segment. Only approvals can complete a request.
const stripe =
  "bg-low [background-image:repeating-linear-gradient(120deg,transparent_0_4px,var(--color-low-bg)_4px_6px)]";
export function AllocationBar() {
  const state = useStore(desk.store);
  const search = useStore(comparison.board, (s) => s.value);
  const requested = state.request?.units;
  if (
    !requested ||
    (!state.holds.length &&
      !state.uncertain &&
      (!search || search.reference !== state.reference || search.limited))
  )
    return null;
  const rows = allocationRows(state.holds, []).filter((r) => r.approved || r.pending);
  const approved = rows.reduce((sum, r) => sum + r.approved, 0);
  const pending = rows.reduce((sum, r) => sum + r.pending, 0);
  const uncovered = remainingUnits(state);
  const complete = approved >= requested && pending === 0;
  return (
    <section
      aria-label="Request coverage"
      className="rounded-md border border-line bg-surface px-4 py-3 text-sm"
    >
      <div
        role="status"
        aria-atomic="true"
        className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium tabular-nums"
      >
        <Icon
          icon={complete ? CircleCheck : ChartNoAxesColumn}
          className={complete ? "text-available" : "text-muted"}
        />
        {complete ? (
          <span className="text-available">
            Covered · {approved} of {requested} {requested === 1 ? "unit" : "units"} approved
          </span>
        ) : (
          <>
            <span>{approved} approved</span>
            <span className={pending ? "text-low" : "text-muted"}>· {pending} pending</span>
            <span>· {uncovered} still needed</span>
            <span className="ml-auto text-xs text-muted">
              {requested} {requested === 1 ? "unit" : "units"} requested
            </span>
            <span className="sr-only">
              Only approved units count toward coverage. {Math.max(0, requested - approved)} still
              need approval.
            </span>
          </>
        )}
      </div>
      <div aria-hidden="true" className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-sm">
        {rows.map(({ bank, approved, pending }) => (
          <div key={bank.id} className="contents">
            {approved > 0 && <span style={{ flexGrow: approved }} className="bg-available" />}
            {pending > 0 && <span style={{ flexGrow: pending }} className={stripe} />}
          </div>
        ))}
        {uncovered > 0 && <span style={{ flexGrow: uncovered }} className="bg-line-strong" />}
      </div>
      {rows.length > 0 && (
        <ul
          aria-label="Coverage by bank"
          className={rows.length > 1 ? "mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs" : "sr-only"}
        >
          {rows.map(({ bank, approved, pending }) => (
            <li key={bank.id} className="flex items-center gap-1.5 tabular-nums">
              <span className="font-medium">{bank.shortName}</span>
              {approved > 0 && (
                <>
                  <span aria-hidden="true" className="size-2 rounded-sm bg-available" />
                  {approved} approved
                </>
              )}
              {pending > 0 && (
                <>
                  <span aria-hidden="true" className={"size-2 rounded-sm " + stripe} />
                  {pending} pending
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
