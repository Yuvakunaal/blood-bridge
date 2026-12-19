import type { BloodGroup } from "@bb/blood-rules";
import { TOAST_CLEARANCE, TopBar, cn, type PersonaOption } from "@bb/ui";
import { Droplet, Hospital, Warehouse } from "lucide-react";
import { useCallback, useState } from "react";
import { useStore } from "zustand";
import { desk } from "./desk/store.js";
import { CompatibilityView } from "./screens/CompatibilityView.js";
import { RequestPanel } from "./screens/RequestPanel.js";
import { AssistantPanel } from "./screens/AssistantPanel.js";
import { RequestTimeline } from "./screens/RequestTimeline.js";
import { HoldPanel } from "./screens/HoldPanel.js";
import { ResultsTable } from "./screens/ResultsTable.js";
import { DESK, NORTHGATE, originOf } from "./sites.js";

const PERSONAS: readonly PersonaOption[] = [
  {
    value: "coordinator",
    label: "Hospital coordinator",
    shortLabel: "Coordinator",
    icon: Hospital,
  },
  {
    value: "staff",
    label: "Blood bank staff",
    shortLabel: "Bank staff",
    icon: Warehouse,
    href: `${originOf(NORTHGATE)}/?persona=staff`,
  },
];

/** The hospital desk: the request, the rules at work, the offers and the timeline. */
export function App() {
  const demo = useStore(desk.store, desk.inDemo);
  const recipient = useStore(desk.store, (s) => s.request?.recipient ?? null);
  const [picked, setPicked] = useState<BloodGroup | null>(null);
  const onGroupChange = useCallback((group: BloodGroup | null) => setPicked(group), []);
  const shown = recipient ?? picked;

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar
        siteName={DESK.name}
        siteIcon={Droplet}
        context={DESK.hospital}
        persona="coordinator"
        personas={PERSONAS}
      />
      <main
        className={cn(
          "mx-auto grid w-full max-w-[1440px] flex-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_420px]",
          TOAST_CLEARANCE,
        )}
      >
        <h1 className="sr-only">Blood Bridge hospital desk</h1>
        <div className="flex min-w-0 flex-col gap-4">
          <RequestPanel key={demo ? "demo" : "desk"} onGroupChange={onGroupChange} />
          <CompatibilityView recipient={shown} preview={recipient === null && picked !== null} />
          <div id="desk-offers" tabIndex={-1}>
            <ResultsTable />
          </div>
          <HoldPanel />
        </div>
        <aside className="flex min-w-0 flex-col gap-4" aria-label="Assistant and request progress">
          <AssistantPanel />
          <RequestTimeline />
        </aside>
      </main>
    </div>
  );
}
