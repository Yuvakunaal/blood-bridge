import { EmptyState, Icon, Panel, RelativeTime, cn, formatClock, useNow } from "@bb/ui";
import {
  BadgeCheck,
  CircleCheck,
  Circle,
  CircleX,
  FilePen,
  FilePlus,
  FileX,
  Hand,
  History,
  Hourglass,
  Inbox,
  ListOrdered,
  Lock,
  TimerOff,
  type LucideIcon,
} from "lucide-react";
import { useStore } from "zustand";
import { comparison } from "../desk/comparison.js";
import { desk, type TimelineKind } from "../desk/store.js";

const ICON_OF: Record<TimelineKind, LucideIcon> = {
  request_drafted: FilePen,
  request_updated: FilePen,
  signed_off: Lock,
  offer_recorded: Inbox,
  new_request: FilePlus,
  request_cancelled: FileX,
  hold_requested: Hand,
  hold_checked: Hourglass,
  hold_approved: BadgeCheck,
  hold_rejected: CircleX,
  hold_expired: TimerOff,
};

/**
 * The live request timeline (docs/design.md): the stages so far, then every event with
 * its time, as it happens.
 */
export function RequestTimeline() {
  const state = useStore(desk.store);
  const now = useNow();
  const replies = useStore(comparison.board, (s) => s.value);
  // A search is over once every bank answered, was declined or timed out. Until then the
  // two stages show how far it is, never a tick for part of it.
  const responses = replies ? Object.values(replies.responses) : [];
  const settled = responses.filter((r) => r.status !== "waiting").length;
  const searching = !!replies && !replies.limited && settled < responses.length;
  const received =
    !searching &&
    (state.offers.length > 0 ||
      (!!replies && !replies.limited && responses.some((r) => r.status === "answered")));
  const progress = searching ? `${settled} of ${responses.length}` : undefined;
  const stages: { label: string; done: boolean; progress?: string | undefined }[] = [
    { label: "Request created", done: state.request !== null },
    { label: "Signed off", done: state.status === "signed_off" },
    { label: "Offers received", done: received, progress },
    {
      label: "Ranked by code",
      done: state.status === "signed_off" && received,
      // Banks already in are ranked, provisionally.
      progress: settled ? progress : undefined,
    },
    { label: "Hold placed", done: state.hold !== null },
    {
      label: "Bank approved",
      done: state.holds.length > 0 && state.holds.every((h) => h.status === "approved"),
    },
  ];

  return (
    <Panel
      title="Request timeline"
      icon={History}
      mobileSummary={state.timeline.length === 0 && "Timeline · No activity yet"}
    >
      <ol className="mb-4 flex flex-col gap-1.5" aria-label="Stages">
        {stages.map((stage) => (
          <li
            key={stage.label}
            className={cn("flex items-center gap-2 text-sm", stage.done ? "text-fg" : "text-faint")}
          >
            <Icon
              icon={stage.done ? CircleCheck : Circle}
              className={stage.done ? "text-available" : undefined}
            />
            {stage.label}
            {stage.progress ? <span className="num text-muted">{stage.progress}</span> : null}
            <span className="sr-only">{stage.done ? "(done)" : "(not yet)"}</span>
          </li>
        ))}
      </ol>
      {state.timeline.length === 0 ? (
        <EmptyState
          icon={ListOrdered}
          title="Nothing yet"
          description="Save a request to start the timeline. Every step appears here with its time."
          className="py-4"
        />
      ) : (
        <ol className="flex flex-col border-t border-line" aria-label="Events" aria-live="polite">
          {state.timeline.map((event) => (
            <li key={event.id} className="flex gap-2.5 border-b border-line py-2 last:border-0">
              <Icon icon={ICON_OF[event.kind]} className="mt-0.5 text-muted" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-sm">{event.text}</p>
                <p className="flex gap-2 text-xs text-muted">
                  <span className="num">{formatClock(event.at, true)}</span>
                  <RelativeTime value={event.at} now={now} />
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
