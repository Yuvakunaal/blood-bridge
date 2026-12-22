import {
  activityLabel,
  seconds,
  stepTimes,
  useActivityTrace,
  type ActivitySpan,
} from "@bb/agent-kit";
import { donorsFor, formatGroup } from "@bb/blood-rules";
import type { BankSite } from "@bb/schemas";
import { Icon, formatDate, useNow } from "@bb/ui";
import {
  ArrowDown,
  ClipboardList,
  Hospital,
  Lock,
  ListOrdered,
  Signature,
  Warehouse,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { comparison, comparisonRank, type Comparison } from "../desk/comparison.js";
import { desk } from "../desk/store.js";
import { BANKS, originOf } from "../sites.js";

// Each search starts before the runtime dispatches its bank tools. Tie a fetch
// and call to that tool, so later hold traffic cannot change the stock history.
export function bankFlow(bank: BankSite, board: Comparison | null, spans: ActivitySpan[]) {
  const report = board?.responses[bank.id];
  const host = new URL(originOf(bank)).host;
  const tool =
    board &&
    spans.find(
      (s) => s.kind === "tool" && s.tool === bank.networkName && s.startedAt >= board.startedAt,
    );
  const child = (kind: string) =>
    tool && spans.find((s) => s.kind === kind && s.parent === tool.id && s.peerOrigin === host);
  const fetch = child("remote_fetch");
  const call = child("remote_call");
  const error = report?.status === "error" ? report.error : "";
  const declined = !call && !fetch && /declined to contact/i.test(error);
  const contacted = !!(call || fetch);
  const state = declined
    ? "Declined"
    : /timed out/i.test(error)
      ? "Timed out"
      : report?.status === "answered"
        ? "Verified"
        : error || board?.limited || tool?.status === "error"
          ? "Failed"
          : contacted
            ? "Running"
            : tool?.status === "running"
              ? "Awaiting consent"
              : "Not contacted";
  const consent = declined
    ? "Declined"
    : contacted
      ? "Allowed"
      : state === "Awaiting consent"
        ? "Awaiting consent"
        : "No contact";
  // Never display a free-form trace value. Only the exact code-written stock
  // enquiry can be shown, and only after the remote call actually began.
  const expected =
    board &&
    "Red cells " +
      donorsFor(board.request.recipient)
        .map((g) => formatGroup(g))
        .join(", ") +
      ": units, earliest expiry, last update?";
  const sent = call && call.requestPayload?.user_message?.text === expected ? expected : null;
  const agents = call
    ? spans.filter(
        (s) =>
          s.kind === "agent" &&
          s.origin === host &&
          s.startedAt >= call.startedAt &&
          s.startedAt <= call.startedAt + (call.durationMs ?? Infinity) &&
          (s.agent === "bank_desk" || s.agent === "stock_checker"),
      )
    : [];
  // Consent comes before any contact, so the time up to the first contact is the
  // visitor's, and only the time after it is the bank's.
  const reached = [fetch, call].filter((s) => !!s).sort((a, b) => a.startedAt - b.startedAt)[0];
  const end = tool?.durationMs === undefined ? undefined : tool.startedAt + tool.durationMs;
  const asked = reached?.startedAt ?? end;
  const waited = tool && asked !== undefined ? asked - tool.startedAt : undefined;
  return {
    bank,
    state,
    consent,
    contacted,
    sent,
    agents: agents.map((s) => ({
      id: s.id,
      agent: activityLabel(s.agent) ?? "Assistant",
      time: s.durationMs === undefined ? null : seconds(s.durationMs),
    })),
    called: !!call,
    // Always allow answers for the visitor: a bank that was asked shows 0 s, not nothing.
    waited:
      waited === undefined
        ? undefined
        : waited >= 100
          ? seconds(waited)
          : contacted
            ? "0 s"
            : null,
    bankTime: !reached ? undefined : end === undefined ? null : seconds(end - reached.startedAt),
    rows: report?.status === "answered" ? report.rows : [],
  };
}

function Signal({
  label,
  work,
  waiting,
}: {
  label: string;
  work?: string | null | undefined;
  waiting?: string | null | undefined;
}) {
  const signal = useRef<HTMLSpanElement>(null);
  const previous = useRef(label);
  useEffect(() => {
    if (
      label !== previous.current &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      signal.current?.animate?.([{ opacity: 1 }, { opacity: 0.65 }, { opacity: 1 }], {
        duration: 240,
      });
    previous.current = label;
  }, [label]);
  return (
    <span className="flow-signal" data-state={label}>
      <span ref={signal}>{label}</span>
      {work && <span className="num">{work}</span>}
      {waiting && <span className="flow-waiting">Waiting for you {waiting}</span>}
    </span>
  );
}

export function Details({ item }: { item: ReturnType<typeof bankFlow> }) {
  return (
    <section
      className="mt-4 space-y-2 border-t border-line pt-4 text-sm"
      aria-label={item.bank.shortName + " call details"}
    >
      <h3 className="font-semibold">{item.bank.name}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt>Consent</dt>
        <dd>{item.consent}</dd>
        <dt>Message sent</dt>
        <dd>{item.sent ?? (item.called ? "Not shown" : "None")}</dd>
        <dt className="flex items-center gap-1">
          <Icon icon={Lock} />
          Withheld
        </dt>
        <dd>Patient name and record number</dd>
        <dt>Agents run</dt>
        <dd>
          {item.agents.length
            ? item.agents.map((s) => (
                <div key={s.id} className="num">
                  {s.agent} · {s.time ?? "Running"}
                </div>
              ))
            : "None"}
        </dd>
        {item.waited !== undefined && (
          <>
            <dt>Waiting for you</dt>
            <dd className="num">{item.waited ?? "None"}</dd>
          </>
        )}
        {item.bankTime !== undefined && (
          <>
            <dt>Bank time</dt>
            <dd className="num">{item.bankTime ?? "In progress"}</dd>
          </>
        )}
      </dl>
      {item.rows.length > 0 && (
        <table className="w-full text-left">
          <caption className="text-left font-semibold">Verified stock</caption>
          <thead>
            <tr>
              <th>Group</th>
              <th>Units</th>
              <th>Earliest expiry</th>
            </tr>
          </thead>
          <tbody className="num">
            {item.rows.map((row) => (
              <tr key={row.group} className="border-t border-line">
                <td>{formatGroup(row.group)}</td>
                <td>{row.units}</td>
                <td>{row.earliestExpiry ? formatDate(row.earliestExpiry) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function NetworkFlow() {
  const trace = useActivityTrace();
  const board = useStore(comparison.board, (s) => s.value);
  const request = useStore(desk.store, (s) => s.request);
  const status = useStore(desk.store, (s) => s.status);
  const [selected, select] = useState<string>();
  const now = useNow();
  const spans = Array.from(trace?.spans.values() ?? []);
  const last = (agent: string) => spans.findLast((s) => s.kind === "agent" && s.agent === agent);
  const bridge = last("bridge_desk");
  const sign = last("request_signoff");
  const items = BANKS.map((bank) => bankFlow(bank, board, spans));
  const detail = items.find((item) => item.bank.id === selected);
  const settled =
    board && !board.limited && Object.values(board.responses).every((r) => r.status !== "waiting");
  const pick =
    settled && board.remaining ? comparisonRank(board, new Date(now)).recommendation : undefined;
  const ranked = pick?.legs.map((l) => BANKS.find((b) => b.id === l.bankId)?.shortName).join(" + ");
  return (
    <section className="bb-flow p-4 text-sm" aria-label="Stock search">
      <div className="flow-node">
        <strong>
          <Icon icon={ClipboardList} />
          Coordinator’s request
        </strong>
        <span className="num">
          {request
            ? request.units +
              (request.units === 1 ? " unit " : " units ") +
              formatGroup(request.recipient) +
              " · " +
              request.urgency +
              " · due " +
              new Date(request.neededBy).toLocaleString("en-GB", {
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })
            : "No request recorded"}
        </span>
      </div>
      <Icon className="mx-auto my-2 text-muted" icon={ArrowDown} />
      <div className="flow-pair">
        <div className="flow-node">
          <strong>
            <Icon icon={Hospital} />
            {activityLabel("bridge_desk")}
          </strong>
          <Signal
            label={
              bridge?.status === "running"
                ? "Running"
                : !bridge || !request
                  ? "Idle"
                  : bridge.status === "error"
                    ? "Failed"
                    : "Finished"
            }
            {...(request ? stepTimes(bridge) : {})}
          />
        </div>
        <div className="flow-node">
          <strong>
            <Icon icon={Signature} />
            {activityLabel("request_signoff")}
          </strong>
          <Signal
            label={
              sign?.status === "running"
                ? "Running"
                : status === "signed_off"
                  ? "Signed off"
                  : "Not signed"
            }
            {...(status === "signed_off" ? stepTimes(sign) : {})}
          />
        </div>
      </div>
      <ol className="flow-banks" aria-label="Banks">
        {items.map((item) => (
          <li key={item.bank.id} data-contact={item.contacted}>
            <button
              type="button"
              className="flow-node"
              aria-pressed={item === detail}
              onClick={() => select(item === detail ? undefined : item.bank.id)}
            >
              <strong>
                <Icon icon={Warehouse} />
                {item.bank.shortName}
              </strong>
              <Signal label={item.state} work={item.bankTime} waiting={item.waited} />
            </button>
          </li>
        ))}
      </ol>
      <div className="flow-node" aria-live="polite">
        <strong>
          <Icon icon={ListOrdered} />
          {ranked
            ? "Ranked by code: " + ranked
            : board?.limited
              ? "Stock check stopped"
              : settled
                ? board.remaining
                  ? items.some((item) => item.state === "Verified")
                    ? "Not enough stock for the whole request"
                    : "No verified replies"
                  : "All units allocated"
                : "Awaiting bank replies"}
        </strong>
      </div>
      {detail ? (
        <Details item={detail} />
      ) : (
        <div className="mt-3 text-muted">
          Select a bank to see consent, the stock enquiry and timings.
        </div>
      )}
    </section>
  );
}
