import { useStore } from "zustand";
import { chatActivity } from "./chat.js";
import { REDACTED_NOTE } from "./turn-guard.js";
import { Button, Icon } from "@bb/ui";
import { Activity, CircleCheck, CircleAlert, Clock, GitFork, History, X } from "lucide-react";
import { createContext, useContext, useSyncExternalStore } from "react";

interface Span {
  id: string;
  kind: string;
  tool?: string;
  agent?: string;
  status: string;
  startedAt: number;
}
export interface ActivityTrace extends EventTarget {
  spans: Map<string, Span>;
  events: unknown[];
}
export const TraceContext = createContext<ActivityTrace | undefined>(undefined);

const labels: Record<string, string> = {
  bridge_desk: "Hospital desk",
  bank_desk: "Stock desk",
  request_signoff: "Doctor review",
  riverside_blood_bank: "Riverside Blood Bank",
  hillview_blood_centre: "Hillview Blood Centre",
  northgate_blood_centre: "Northgate Blood Centre",
  website_get_desk_state: "Read request",
  website_draft_request: "Draft request",
  website_compatible_groups: "Check compatible groups",
  website_record_offer: "Record offer",
  website_rank_offers: "Rank offers",
  website_sign_off_request: "Confirm sign-off",
  website_get_stock: "Read stock",
};

// Display only known operation names, time and execution status. Never copy
// chat messages, arguments, responses or request headers into this summary.
function RecentActivity() {
  const trace = useContext(TraceContext);
  useSyncExternalStore(
    (notify) => {
      trace?.addEventListener("event", notify);
      return () => trace?.removeEventListener("event", notify);
    },
    () => trace?.events.length ?? 0,
  );
  const rows = Array.from(trace?.spans.values() ?? [])
    .filter((s) => s.kind === "agent" || s.kind === "tool")
    .slice(-12)
    .reverse();
  if (!rows.length)
    return (
      <p className="text-sm text-muted">
        Ask the assistant a question to see which agents and tools it uses.
      </p>
    );
  return (
    <ol className="divide-y divide-line text-sm">
      {rows.map((s) => (
        <li key={s.id} className="flex items-center gap-3 py-2">
          <span className="num text-muted">
            {new Date(performance.timeOrigin + s.startedAt).toLocaleTimeString("en-GB")}
          </span>
          <span>{labels[s.tool ?? s.agent ?? ""] ?? "Assistant"}</span>
          <span
            className={`ml-auto flex items-center gap-1 ${
              s.status === "running"
                ? "text-info"
                : s.status === "error"
                  ? "text-urgent"
                  : "text-muted"
            }`}
          >
            <Icon
              icon={
                s.status === "running" ? Clock : s.status === "error" ? CircleAlert : CircleCheck
              }
            />
            {s.status === "running" ? "Running" : s.status === "error" ? "Failed" : "Finished"}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ActivityDrawer() {
  const diagnostic = useStore(chatActivity, (s) => s.diagnostic);
  const notice = useStore(chatActivity, (s) => s.notice);
  const redacted = useStore(chatActivity, (s) => s.redacted);
  return (
    <dialog
      aria-labelledby="activity-title"
      id="assistant-activity"
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientX < event.currentTarget.getBoundingClientRect().left
        )
          event.currentTarget.close();
      }}
    >
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Icon icon={Activity} className="text-muted" />
        <h2 className="flex-1 text-lg font-semibold" id="activity-title">
          Activity and agent map
        </h2>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Close activity"
          icon={X}
          onClick={(event) => event.currentTarget.closest("dialog")?.close()}
        />
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <section className="border-b border-line p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <Icon icon={History} className="text-muted" />
            Recent activity
          </h3>
          {redacted && <p className="text-sm text-muted">{REDACTED_NOTE}</p>}
          {notice && <p className="text-sm text-muted">{notice}</p>}
          {diagnostic && (
            <p className="whitespace-pre-line wrap-anywhere text-sm text-urgent">{diagnostic}</p>
          )}
          <RecentActivity />
        </section>
        <section className="p-4">
          <h3 className="mb-2 flex items-center gap-2 font-semibold">
            <Icon icon={GitFork} className="text-muted" />
            Agent map
          </h3>
          <div data-ns-slot="agents" />
        </section>
        <div data-ns-slot="header" />
      </div>
    </dialog>
  );
}
