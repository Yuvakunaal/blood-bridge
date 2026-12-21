import type { BankAllocation } from "@bb/blood-rules";
import { Icon } from "@bb/ui";
import { ChartNoAxesColumn } from "lucide-react";
import { useStore } from "zustand";
import { desk, type DeskHold } from "../desk/store.js";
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

// Each column uses the full request as its scale. In particular a pending
// unit never extends the approved bar. The table provides the exact counts.
function Count({ units, total, color }: { units: number; total: number; color: string }) {
  return (
    <td className="num py-1 pl-2">
      <div className="flex items-center justify-end gap-1">
        <div aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-sm bg-line">
          <div className={"h-full " + color} style={{ width: (units / total) * 100 + "%" }} />
        </div>
        <span className="min-w-[2ch]">{units}</span>
      </div>
    </td>
  );
}

export function AllocationBar({ plan = [], label }: { plan?: Leg[]; label: string }) {
  const holds = useStore(desk.store, (s) => s.holds);
  const requested = useStore(desk.store, (s) => s.request?.units);
  const uncertain = useStore(desk.store, (s) => s.uncertain);
  if (!requested) return null;
  const showPlan = plan.length > 0 && !uncertain;
  const rows = allocationRows(holds, uncertain ? [] : plan);
  const approved = rows.reduce((sum, row) => sum + row.approved, 0);
  const uncovered = Math.max(0, requested - approved);
  return (
    <section aria-label={label} className="space-y-2 bg-surface px-4 py-3 text-sm">
      <div className="flex flex-wrap justify-between gap-1 font-medium">
        <span className="flex items-center gap-1.5">
          <Icon icon={ChartNoAxesColumn} />
          <span className="num">
            {approved} of {requested}
          </span>{" "}
          approved
        </span>
        <span>
          <span className="num">{uncovered}</span> still uncovered
        </span>
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: requested }, (_, i) => (
          <span
            key={i}
            className={
              "h-2 flex-1 rounded-sm " + (i < approved ? "bg-available" : "bg-line-strong")
            }
          />
        ))}
      </div>
      {!!rows.length && (
        <table className="w-full text-right">
          <caption className="sr-only">
            Units by bank. Only approved units reduce the uncovered total.
          </caption>
          <thead className="text-muted">
            <tr>
              <th scope="col" className="text-left font-medium">
                Bank
              </th>
              <th scope="col" className="font-medium">
                Approved
              </th>
              <th scope="col" className="font-medium">
                Pending
              </th>
              {showPlan && (
                <th scope="col" className="font-medium">
                  Proposed
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ bank, approved, pending, proposed }) => (
              <tr className="border-t border-line" key={bank.id}>
                <th scope="row" className="py-1 text-left font-medium">
                  {bank.shortName}
                </th>
                <Count units={approved} total={requested} color="bg-available" />
                <Count units={pending} total={requested} color="bg-low" />
                {showPlan && <Count units={proposed} total={requested} color="bg-muted" />}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
