import { Button, Icon, TOAST_CLEARANCE, TopBar, cn, type PersonaOption } from "@bb/ui";
import { ExternalLink, Hospital, Warehouse } from "lucide-react";
import { useEffect, useState } from "react";
import { bank } from "./bank.js";
import { AssistantPanel } from "./screens/AssistantPanel.js";
import { BankDetails } from "./screens/BankDetails.js";
import { HoldsInbox } from "./screens/HoldsInbox.js";
import { StockTable } from "./screens/StockTable.js";
import { BANK, DESK, originOf } from "./sites.js";

type Persona = "coordinator" | "staff";

const PERSONAS: readonly PersonaOption[] = [
  {
    value: "coordinator",
    label: "Hospital coordinator",
    shortLabel: "Coordinator",
    icon: Hospital,
  },
  { value: "staff", label: "Blood bank staff", shortLabel: "Bank staff", icon: Warehouse },
];

function personaFromUrl(): Persona {
  return new URLSearchParams(location.search).get("persona") === "coordinator"
    ? "coordinator"
    : "staff";
}

/**
 * The bank's own site. Everyone sees the stock board; the staff persona also sees the
 * holds waiting for approval (docs/blood_bridge.md, sections 9.2 and 9.3).
 */
export function App() {
  const [persona, setPersona] = useState<Persona>(personaFromUrl);
  // Live stock and holds from the bank's database, kept current while the page is open.
  useEffect(() => bank.watch(), []);

  const switchTo = (value: string) => {
    const next: Persona = value === "staff" ? "staff" : "coordinator";
    const url = new URL(location.href);
    url.searchParams.set("persona", next);
    history.replaceState(null, "", url);
    setPersona(next);
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar
        siteName={BANK.name}
        siteIcon={Warehouse}
        context={BANK.address}
        persona={persona}
        personas={PERSONAS}
        onPersonaChange={switchTo}
        actions={
          <Button asChild size="sm" variant="ghost">
            <a href={originOf(DESK)} target="_blank" rel="noopener">
              Open {DESK.name}
              <Icon icon={ExternalLink} className="size-3.5" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        }
      />
      <main
        className={cn(
          "mx-auto grid w-full max-w-[1440px] flex-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_420px]",
          TOAST_CLEARANCE,
        )}
      >
        <h1 className="sr-only">
          {BANK.name}: {persona === "staff" ? "staff desk" : "stock board"}
        </h1>
        <div className="flex min-w-0 flex-col gap-4">
          {persona === "staff" ? <HoldsInbox /> : null}
          <StockTable canEdit={persona === "staff"} />
        </div>
        <aside className="flex min-w-0 flex-col gap-4" aria-label="Assistant and bank details">
          <AssistantPanel />
          <BankDetails />
        </aside>
      </main>
    </div>
  );
}
