import { useStore } from "zustand";
import { chatActivity } from "./chat.js";
import { activityLabel, plainReason, stepTimes } from "./plain-activity.js";
import { REDACTED_NOTE } from "./turn-guard.js";
import { Button, Icon } from "@bb/ui";
import {
  Activity,
  CircleCheck,
  CircleAlert,
  Clock,
  Network,
  GitFork,
  History,
  X,
} from "lucide-react";
import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";

export interface ActivitySpan {
  origin?: string;
  parent?: string;
  peerOrigin?: string;
  network?: string;
  durationMs?: number;
  requestPayload?: { user_message?: { text?: string } };
  id: string;
  kind: string;
  tool?: string;
  agent?: string;
  status: string;
  startedAt: number;
}
export interface ActivityTrace extends EventTarget {
  spans: Map<string, ActivitySpan>;
  events: unknown[];
}
export const TraceContext = createContext<ActivityTrace | undefined>(undefined);

export const FlowContext = createContext<ReactNode>(null);

// Display only known operation names, time and execution status. Never copy
// chat messages, arguments, responses or request headers into this summary.
export function useActivityTrace() {
  const trace = useContext(TraceContext);
  useSyncExternalStore(
    (notify) => {
      trace?.addEventListener("event", notify);
      return () => trace?.removeEventListener("event", notify);
    },
    () => trace?.events.length ?? 0,
  );
  return trace;
}

function StepTime({ span, spans }: { span: ActivitySpan; spans: ActivitySpan[] }) {
  const contacts = spans
    .filter((s) => s.parent === span.id && /^remote_/.test(s.kind))
    .map((s) => s.startedAt);
  const { work, waiting } = stepTimes(span, {
    atBank: !!span.origin && span.origin !== location.host,
    contact: contacts.length ? Math.min(...contacts) : undefined,
  });
  if (!work) return null;
  return (
    <span className="num text-muted">
      {work}
      {waiting ? ` · waiting for you ${waiting}` : ""}
    </span>
  );
}

function RecentActivity() {
  const trace = useActivityTrace();
  const spans = Array.from(trace?.spans.values() ?? []);
  const rows = spans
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
        <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <span className="num text-muted">
            {new Date(performance.timeOrigin + s.startedAt).toLocaleTimeString("en-GB")}
          </span>
          <span>{activityLabel(s.tool ?? s.agent) ?? "Assistant"}</span>
          <span
            className={`ml-auto flex flex-wrap items-center justify-end gap-1 ${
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
            <StepTime span={s} spans={spans} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ActivityDrawer() {
  const flow = useContext(FlowContext);
  const [tab, setTab] = useState<"Flow" | "Log">("Flow");
  const diagnostic = useStore(chatActivity, (s) => s.diagnostic);
  const notice = useStore(chatActivity, (s) => s.notice);
  const redacted = useStore(chatActivity, (s) => s.redacted);
  return (
    <dialog
      data-flow={flow ? "true" : undefined}
      aria-labelledby="activity-title"
      id="assistant-activity"
      onKeyDown={(event) => {
        if (event.key !== "Tab" || event.defaultPrevented) return;
        const stops = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "button, a[href], input, select, textarea, summary, [tabindex]",
          ),
        ).filter(
          (el) =>
            el.tabIndex >= 0 &&
            !el.matches(":disabled") &&
            !el.closest("[inert]") &&
            el.getClientRects().length,
        );
        const first = stops[0],
          last = stops.at(-1);
        if (first && last && document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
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
      {flow && (
        <div
          role="tablist"
          aria-label="Activity view"
          className="flex gap-2 border-b border-line px-4 py-2"
        >
          {(["Flow", "Log"] as const).map((name) => (
            <Button
              key={name}
              size="sm"
              variant={tab === name ? "secondary" : "ghost"}
              icon={name === "Flow" ? Network : History}
              role="tab"
              id={"activity-" + name}
              aria-selected={tab === name}
              tabIndex={tab === name ? 0 : -1}
              aria-controls={"panel-" + name}
              onClick={() => setTab(name)}
              onKeyDown={(e) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
                e.preventDefault();
                const next =
                  e.key === "Home"
                    ? "Flow"
                    : e.key === "End"
                      ? "Log"
                      : tab === "Flow"
                        ? "Log"
                        : "Flow";
                setTab(next);
                document.getElementById("activity-" + next)?.focus();
              }}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {(redacted || notice || diagnostic) && (
          <div className="border-b border-line p-4">
            {redacted && <p className="text-sm text-muted">{REDACTED_NOTE}</p>}
            {notice && <p className="text-sm text-muted">{notice}</p>}
            {diagnostic && (
              <p className="whitespace-pre-line wrap-anywhere text-sm text-urgent">
                {plainReason(diagnostic)}
              </p>
            )}
          </div>
        )}
        {flow && (
          <div
            id="panel-Flow"
            role="tabpanel"
            aria-labelledby="activity-Flow"
            hidden={tab !== "Flow"}
          >
            {flow}
          </div>
        )}
        <div
          id="panel-Log"
          role={flow ? "tabpanel" : undefined}
          aria-labelledby={flow ? "activity-Log" : undefined}
          hidden={!!flow && tab !== "Log"}
        >
          <section className="border-b border-line p-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <Icon icon={History} className="text-muted" />
              Recent activity
            </h3>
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
      </div>
    </dialog>
  );
}
