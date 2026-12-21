import { TOAST_CLEARANCE, TopBar, cn } from "@bb/ui";
import { useEffect } from "react";
import { bank } from "./bank.js";
import { AssistantPanel } from "./screens/AssistantPanel.js";
import { BankDetails } from "./screens/BankDetails.js";
import { Refill } from "./screens/Refill.js";
import { BreakDemo } from "./screens/BreakDemo.js";
import { HoldsInbox } from "./screens/HoldsInbox.js";
import { StockTable } from "./screens/StockTable.js";
import { BANK } from "./sites.js";

/**
 * Links from before this site had one role carried ?persona=staff or
 * ?persona=coordinator. Both open the staff page, at the root URL.
 */
export function dropPersonaParam() {
  const url = new URL(location.href);
  if (!url.searchParams.has("persona")) return;
  url.searchParams.delete("persona");
  history.replaceState(history.state, "", url);
}

/**
 * The bank's own site, always its staff page: holds waiting for approval, the live stock
 * board with edits, and the bank's assistant (docs/blood_bridge.md, section 9.2).
 * Hospitals reach the bank through Blood Bridge's assistant, not through this page.
 */
export function App() {
  // Live stock and holds from the bank's database, kept current while the page is open.
  useEffect(() => {
    dropPersonaParam();
    return bank.watch();
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar siteName={BANK.name} context={BANK.address} />
      <main
        className={cn(
          "mx-auto grid w-full max-w-[1440px] flex-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_420px]",
          TOAST_CLEARANCE,
        )}
      >
        <h1 className="sr-only">{BANK.name}: staff desk</h1>
        <div className="flex min-w-0 flex-col gap-4">
          {BANK.id === "hillview" && <BreakDemo />}
          <HoldsInbox />
          <StockTable />
          <Refill />
        </div>
        <aside className="flex min-w-0 flex-col gap-4" aria-label="Assistant and bank details">
          <AssistantPanel />
          <BankDetails />
        </aside>
      </main>
    </div>
  );
}
