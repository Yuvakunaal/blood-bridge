import type { BloodGroup } from "@bb/blood-rules";
import { TOAST_CLEARANCE, TopBar, Panel, Icon, cn } from "@bb/ui";
import { Network, ExternalLink, ClipboardList, MessagesSquare, ListOrdered } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useStore } from "zustand";
import { watchHolds } from "./desk/hold-watch.js";
import { desk } from "./desk/store.js";
import { CompatibilityView } from "./screens/CompatibilityView.js";
import { RequestPanel } from "./screens/RequestPanel.js";
import { AssistantPanel } from "./screens/AssistantPanel.js";
import { RequestTimeline } from "./screens/RequestTimeline.js";
import { AllocationBar } from "./screens/AllocationBar.js";
import { HoldPanel } from "./screens/HoldPanel.js";
import { ResultsTable } from "./screens/ResultsTable.js";
import { BANKS, DESK, originOf } from "./sites.js";

/**
 * The hospital desk: the request, the rules at work, the offers and the timeline. This
 * site is always the hospital coordinator's; Northgate's staff work on Northgate's site.
 */
export function App() {
  const [launcher, setLauncher] = useState<HTMLDivElement | null>(null);
  const demo = useStore(desk.store, desk.inDemo);
  const recipient = useStore(desk.store, (s) => s.request?.recipient ?? null);
  const [picked, setPicked] = useState<BloodGroup | null>(null);
  const onGroupChange = useCallback((group: BloodGroup | null) => setPicked(group), []);
  const shown = recipient ?? picked;
  // A bank's decision on a pending hold shows here while the page is open.
  useEffect(() => watchHolds(), []);

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar siteName={DESK.name} context={DESK.hospital} />
      <nav
        aria-label="Desk sections"
        className="sticky top-0 z-20 grid grid-cols-3 border-b border-line bg-surface md:hidden"
      >
        {[
          { id: "desk-request", label: "Request", icon: ClipboardList },
          { id: "desk-assistant", label: "Assistant", icon: MessagesSquare },
          { id: "desk-offers", label: "Offers", icon: ListOrdered },
        ].map(({ id, label, icon }) => (
          <a
            key={id}
            href={`#${id}`}
            className="flex min-h-11 items-center justify-center gap-1.5 text-sm font-medium hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <Icon icon={icon} />
            {label}
          </a>
        ))}
      </nav>
      <main
        className={cn(
          "mx-auto grid w-full max-w-[1440px] flex-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_420px]",
          TOAST_CLEARANCE,
        )}
      >
        <h1 className="sr-only">Blood Bridge hospital desk</h1>
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="The network" icon={Network} bodyClassName="space-y-3 p-4">
            {!demo && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-md text-base">
                  Find compatible red cells across three banks and request a hold for staff
                  approval.
                </p>
                <div ref={setLauncher} className="empty:hidden" />
              </div>
            )}
            <p className="text-sm text-muted">
              Open a bank as staff to review holds or update sample stock.
            </p>
            <ul className="grid gap-2 md:grid-cols-3">
              {BANKS.map((bank) => (
                <li key={bank.id}>
                  <a
                    href={originOf(bank) + "/"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 rounded-md border border-line px-3 py-2 text-sm hover:bg-subtle"
                  >
                    <span className="font-medium">{bank.name}</span>
                    <span className="num ml-auto whitespace-nowrap text-muted">
                      {bank.travelMinutes} min
                    </span>
                    <Icon icon={ExternalLink} className="text-muted" />
                    <span className="sr-only">Open staff page in a new tab</span>
                  </a>
                </li>
              ))}
            </ul>
          </Panel>
          <div id="desk-request" tabIndex={-1} role="group" aria-label="Request">
            <RequestPanel key={demo ? "demo" : "desk"} onGroupChange={onGroupChange} />
          </div>
          <CompatibilityView recipient={shown} preview={recipient === null && picked !== null} />
          <div
            id="desk-offers"
            role="group"
            aria-label="Offers"
            tabIndex={-1}
            className="space-y-3"
          >
            <AllocationBar />
            <ResultsTable />
          </div>
          <HoldPanel />
        </div>
        <aside
          id="desk-assistant"
          tabIndex={-1}
          className="flex min-w-0 flex-col gap-4"
          aria-label="Assistant and request progress"
        >
          <AssistantPanel launcher={launcher} />
          <RequestTimeline />
        </aside>
      </main>
    </div>
  );
}
