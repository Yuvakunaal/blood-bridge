import { chatActivity, sendAsVisitor } from "@bb/agent-kit";
import { formatGroup, holdable, STALE_AFTER_MINUTES, staleGroups } from "@bb/blood-rules";
import { Badge, Button, Panel, Tooltip, formatDate, formatDateTime, useNow, cn } from "@bb/ui";
import { ListOrdered, Clock3, LockKeyhole } from "lucide-react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import {
  comparisonRank,
  recommendation,
  failure,
  noReserveReason,
  type Comparison,
} from "../desk/comparison.js";
import { useConfirmation, type Confirmation } from "../desk/confirmation.js";
import { desk } from "../desk/store.js";
import { allocationRows } from "./AllocationBar.js";
import { BANKS, originOf } from "../sites.js";

const listed = new Intl.ListFormat("en-GB", { type: "conjunction" });

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-t border-line py-2">
      <dt className="text-muted">{label}</dt>
      <dd className="num ml-auto text-right">{children}</dd>
    </div>
  );
}

function statusLabel(
  response: Comparison["responses"][string],
  status: string | undefined,
  confirmation: Confirmation,
  declined: boolean,
) {
  if (confirmation === "waiting") return "Waiting for your confirmation";
  if (confirmation) return "Confirmation unresolved";
  if (status === "rejected") return "Hold rejected";
  if (status === "expired") return "Hold expired";
  if (response.status === "waiting") return "Awaiting reply";
  if (response.status === "error") return declined ? "Not asked" : "No reply";
  return "No hold";
}

function UsedButton({ name }: { name: string }) {
  // aria-disabled keeps the explanation reachable by keyboard. This control has no action.
  return (
    <Tooltip content="This bank cannot take another hold for this request. See the hold details below.">
      <Button
        type="button"
        aria-label={"Reserve at " + name}
        aria-disabled="true"
        size="sm"
        icon={LockKeyhole}
        className="w-full cursor-not-allowed bg-subtle text-muted"
      >
        Reserve
      </Button>
    </Tooltip>
  );
}

export function BankComparison({ state }: { state: Comparison }) {
  const mixed = useStore(chatActivity, (s) => s.hinglish);
  const now = useNow();
  const rank = comparisonRank(state, now);
  const pending =
    state.limited || Object.values(state.responses).some((r) => r.status === "waiting");
  const pick = rank.recommendation;
  const legs = holdable(rank);
  const active = useStore(chatActivity, (s) => s.active);
  const demo = useStore(chatActivity, (s) => s.demo);
  const uncertain = useStore(desk.store, (s) => s.uncertain);
  const holds = useStore(desk.store, (s) => s.holds);
  const confirmation = useConfirmation();
  const counts = allocationRows(holds, []);
  // Reserve actions use the remaining request. Keep the full search visible even
  // when the last approval removes every bank from the actionable ranking.
  const display = state.used.length
    ? comparisonRank({ ...state, used: [], remaining: state.request.units }, now)
    : rank;
  const order = display.ranked.map((r) => r.bankId);
  // Put unranked banks (including declined and late replies) last without inventing ranks.
  const banks = [
    ...order.map((id) => BANKS.find((bank) => bank.id === id)!),
    ...BANKS.filter((bank) => !order.includes(bank.id)),
  ];
  const message = state.limited
    ? mixed
      ? "Stock check ruk gaya."
      : "Stock check stopped."
    : pending
      ? mixed
        ? "Abhi kuch jawab baaki hain."
        : "Waiting for replies."
      : state.remaining && (!pick || pick.kind === "split")
        ? recommendation(rank, mixed, state)
        : null;

  return (
    <Panel
      title="Bank replies"
      icon={ListOrdered}
      bodyClassName="p-3"
      actions={<span className="text-xs text-muted">Stock snapshot at search time</span>}
    >
      <div role="status" className="text-sm font-medium empty:hidden mb-3">
        {message}
      </div>
      {(!state.limited || banks.some((b) => state.responses[b.id]?.status === "answered")) && (
        <div className="grid gap-3 md:grid-cols-3 md:gap-y-0">
          {banks.map((bank) => {
            const response = state.responses[bank.id]!;
            if (state.limited && response.status !== "answered") return null;
            const rows = response.status === "answered" ? response.rows : [];
            const position = order.indexOf(bank.id) + 1;
            const late = display.late.find((l) => l.bankId === bank.id);
            const selected = legs.some((l) => l.bankId === bank.id);
            const allocation =
              legs.find((l) => l.bankId === bank.id) ??
              rank.ranked.find((l) => l.bankId === bank.id && l.units === state.remaining);
            const count = counts.find((r) => r.bank.id === bank.id);
            const hold = holds.find((h) => h.bankId === bank.id);
            const used = state.used.includes(bank.id);
            const offered = !!allocation && !pending && !demo && !uncertain;
            // Replies still on their way: the line above the cards says so.
            const settled = !pending || state.limited;
            const declined =
              response.status === "error" && /declined to contact/i.test(response.error);
            // Warn as the ranking judges: only about the groups this bank's offer takes units
            // from. Old stock the offer leaves alone gets a quiet note on its own row.
            const ranked = display.ranked.find((l) => l.bankId === bank.id);
            const offer = [...legs, ...rank.ranked, ...holdable(display), ...display.ranked].find(
              (l) => l.bankId === bank.id,
            );
            const stale = staleGroups(offer?.lines ?? [], ranked?.rows ?? []);
            const unusedAndOld = (r: (typeof rows)[number]) =>
              !stale.includes(r.group) &&
              Math.floor((now.getTime() - Date.parse(r.updatedAt)) / 60000) > STALE_AFTER_MINUTES;
            return (
              <section
                key={bank.id}
                aria-label={bank.name}
                className={cn(
                  "grid min-w-0 rounded-md border border-line px-3 py-3 text-sm md:row-span-7 md:grid-rows-subgrid",
                  late && "bg-subtle",
                  position === 1 && "border-available-line",
                )}
              >
                <header className="flex flex-wrap items-center gap-1.5 self-start">
                  <h3 className="flex items-center gap-1.5 font-semibold">
                    {position > 0 && (
                      <span
                        className={cn(
                          "num rounded-sm px-1.5 py-0.5 text-xs",
                          position === 1 ? "bg-available text-surface" : "bg-subtle text-muted",
                        )}
                      >
                        <span className="sr-only">Rank </span>
                        {position}
                      </span>
                    )}
                    <a
                      className="hover:underline underline-offset-4"
                      href={originOf(bank) + "/"}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {bank.name}
                    </a>
                  </h3>
                  {position === 1 && (
                    <Badge tone="available">{pending ? "Provisional" : "Best match"}</Badge>
                  )}
                </header>
                <div className="flex flex-wrap items-start gap-1 py-2.5 tabular-nums">
                  {!!count?.approved && (
                    <Badge tone="available">Hold approved · {count.approved}</Badge>
                  )}
                  {!!count?.pending && <Badge tone="low">Hold pending · {count.pending}</Badge>}
                  {!count?.approved && !count?.pending && (
                    <Badge tone={response.status === "error" && !declined ? "low" : "neutral"}>
                      {statusLabel(
                        response,
                        hold?.status,
                        uncertain?.bankId === bank.id ? confirmation : null,
                        declined,
                      )}
                    </Badge>
                  )}
                </div>
                <dl className="grid md:row-span-4 md:grid-rows-subgrid">
                  <Fact label="Travel">{bank.travelMinutes} min</Fact>
                  <Fact label="Available">
                    {rows.length
                      ? rows.map((row) => (
                          <div key={row.group} className="font-semibold">
                            {row.units} {row.units === 1 ? "unit" : "units"} ·{" "}
                            {formatGroup(row.group)}
                          </div>
                        ))
                      : "—"}
                  </Fact>
                  <Fact label="Expiry">
                    {rows.length
                      ? rows.map((row) => (
                          <div key={row.group}>
                            {rows.length > 1 && formatGroup(row.group) + " · "}
                            {row.earliestExpiry ? formatDate(row.earliestExpiry) : "—"}
                            {display.excluded.some(
                              (e) => e.offer.bankId === bank.id && e.offer.group === row.group,
                            ) && (
                              <div className="font-sans text-xs text-low">
                                Expires before needed
                              </div>
                            )}
                          </div>
                        ))
                      : "—"}
                  </Fact>
                  <Fact label="Stock checked">
                    {rows.length
                      ? rows.map((row) => (
                          <div key={row.group}>
                            {rows.length > 1 && formatGroup(row.group) + " · "}
                            <time dateTime={row.updatedAt}>{formatDateTime(row.updatedAt)}</time>
                            {unusedAndOld(row) && (
                              <div className="font-sans text-xs text-muted">
                                Not used, may be out of date
                              </div>
                            )}
                          </div>
                        ))
                      : "—"}
                    {stale.length > 0 && (
                      <span className="mt-1 flex items-center justify-end gap-1 font-sans text-xs text-low">
                        <Clock3 aria-hidden="true" size={13} />
                        {listed.format(stale.map((g) => formatGroup(g)))} stock may be out of date
                      </span>
                    )}
                  </Fact>
                </dl>
                <div className="self-end pt-2 empty:hidden">
                  {response.status === "error" && (
                    <p className="wrap-anywhere text-muted">
                      {failure(bank, response.error, mixed)}{" "}
                      {mixed ? "Ask banks dobara dabaiye." : "Select Ask banks to retry."}
                    </p>
                  )}
                  {late && (
                    <p className="text-low">
                      {mixed ? `${late.minutesLate} min late hoga.` : late.reason}
                    </p>
                  )}
                  {response.status !== "answered" || !settled ? null : used && !pending && !demo ? (
                    <UsedButton name={bank.shortName} />
                  ) : offered ? (
                    <Button
                      className="w-full"
                      size="sm"
                      variant={selected ? "primary" : "secondary"}
                      disabled={active}
                      onClick={() => sendAsVisitor("Reserve at " + bank.shortName)}
                    >
                      Reserve {allocation.units} at {bank.shortName}
                    </Button>
                  ) : late ? null : (
                    <p className="text-muted">
                      {noReserveReason(bank.id, state, rank, mixed, {
                        demo,
                        unresolved: !!uncertain,
                      })}
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
