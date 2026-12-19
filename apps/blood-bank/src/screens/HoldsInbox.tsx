import { EmptyState, Panel } from "@bb/ui";
import { Inbox } from "lucide-react";

/** Holds waiting for staff approval. Holds are made on this site from milestone 2. */
export function HoldsInbox() {
  return (
    <Panel title="Holds waiting for approval" icon={Inbox}>
      <EmptyState
        icon={Inbox}
        title="No holds waiting"
        description="When a hospital reserves units on this site, the hold appears here for you to approve or decline."
      />
    </Panel>
  );
}
