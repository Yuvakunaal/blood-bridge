import { chatActivity, sendAsVisitor } from "@bb/agent-kit";
import { formatGroup } from "@bb/blood-rules";
import { Button, Panel, formatDate, formatDateTime, useNow } from "@bb/ui";
import { ListOrdered } from "lucide-react";
import { useStore } from "zustand";
import { comparisonRank, recommendation, failure, type Comparison } from "../desk/comparison.js";
import { desk } from "../desk/store.js";
import { AllocationBar } from "./AllocationBar.js";
import { BANKS, originOf } from "../sites.js";

export function BankComparison({ state }: { state: Comparison }) {
  const mixed = useStore(chatActivity, (s) => s.hinglish);
  const now = useNow();
  const rank = comparisonRank(state, new Date(now));
  const pending = Object.values(state.responses).some((r) => r.status === "waiting");
  const pick = rank.recommendation;
  const active = useStore(chatActivity, (s) => s.active);
  // The guided demo stops at the ranked recommendation: no holds.
  const demo = useStore(chatActivity, (s) => s.demo);
  const uncertain = useStore(desk.store, (s) => s.uncertain);
  return (
    <Panel title="Bank replies" icon={ListOrdered} bodyClassName="p-0">
      <div aria-live="polite" className="border-b border-line px-4 py-3 text-sm font-medium">
        {state.limited
          ? mixed
            ? "Stock check ruk gaya."
            : "Stock check stopped."
          : pending
            ? (mixed ? "Abhi kuch jawab baaki hain. " : "Waiting for replies. ") +
              (pick ? recommendation(rank, mixed, state) : "")
            : recommendation(rank, mixed, state)}
      </div>
      {!pending && !state.limited && (
        <div className="border-b border-line">
          <AllocationBar label="Comparison coverage" plan={pick?.legs ?? []} />
        </div>
      )}
      {!state.limited && (
        <div className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
          {BANKS.map((bank) => {
            const response = state.responses[bank.id]!;
            const late =
              response.status === "answered" && rank.late.find((l) => l.bankId === bank.id);
            const selected = pick?.legs.some((l) => l.bankId === bank.id);
            const allocation =
              pick?.legs.find((l) => l.bankId === bank.id) ??
              rank.ranked.find((l) => l.bankId === bank.id && l.units === state.remaining);
            return (
              <section
                key={bank.id}
                aria-label={bank.name}
                className={"min-w-0 p-3 text-sm " + (late ? "bg-subtle text-muted" : "")}
              >
                <h3 className="font-semibold">
                  <a
                    className="underline underline-offset-4"
                    href={originOf(bank) + "/"}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {bank.name}
                  </a>
                </h3>
                <p className="num mt-1 text-xs text-muted">
                  {bank.travelMinutes} min{" "}
                  {selected && (pending ? "· Provisional" : "· Recommended")}
                </p>
                {response.status === "waiting" ? (
                  <p className="mt-3">
                    {mixed ? "Jawab ka intezaar hai…" : "Waiting for a reply…"}
                  </p>
                ) : response.status === "error" ? (
                  <p className="mt-3 wrap-anywhere">
                    {failure(bank, response.error, mixed)}
                    <br />
                    {mixed ? "Ask banks dobara dabaiye." : "Select Ask banks to retry."}
                  </p>
                ) : (
                  <>
                    {late && (
                      <p className="mt-2 font-medium">
                        {mixed ? `${late.minutesLate} min late hoga.` : late.reason}
                      </p>
                    )}
                    <p className="mt-2">
                      {mixed
                        ? bank.shortName +
                          " mein " +
                          response.rows
                            .map((r) => r.units + " " + formatGroup(r.group))
                            .join(", ") +
                          " available hain."
                        : response.reply}
                    </p>
                    {allocation && !pending && !uncertain && !demo && (
                      <Button
                        className="mt-2"
                        size="sm"
                        variant={selected ? "primary" : "secondary"}
                        disabled={active}
                        onClick={() => sendAsVisitor("Reserve at " + bank.shortName)}
                      >
                        Reserve {allocation.units} at {bank.shortName}
                      </Button>
                    )}
                    {state.used.includes(bank.id) && (
                      <p className="mt-2">
                        See hold below. This bank cannot take another hold for this request.
                      </p>
                    )}
                    <ul className="mt-2 divide-y divide-line">
                      {response.rows.map((row) => {
                        const excluded = rank.excluded.find(
                          (e) => e.offer.bankId === bank.id && e.offer.group === row.group,
                        );
                        return (
                          <li key={row.group} className="py-2">
                            <div className="num flex justify-between font-medium">
                              <span>{formatGroup(row.group)}</span>
                              <span>
                                {row.units} {row.units === 1 ? "unit" : "units"}
                              </span>
                            </div>
                            <div className="text-xs text-muted">
                              {row.earliestExpiry && (
                                <>
                                  Expiry {formatDate(row.earliestExpiry)}
                                  <br />
                                </>
                              )}
                              {row.editedAt ? "Staff edit" : "Stock as of"}{" "}
                              {formatDateTime(row.editedAt ?? row.updatedAt)}
                            </div>
                            {excluded && <p className="text-xs">Expires before needed</p>}
                            {rank.ranked
                              .find((b) => b.bankId === bank.id)
                              ?.rows.some((r) => r.offer.group === row.group && r.stale) && (
                              <p className="text-xs">Stock may be out of date.</p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
