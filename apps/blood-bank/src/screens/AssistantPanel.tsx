import { AgentPanel } from "@bb/agent-kit";
import { BANK } from "../sites.js";

const GREETING = `I can tell you ${BANK.name}'s red cell stock: units by blood group, the earliest expiry and when the stock was last updated.`;

/** The bank's own assistant. It reads the stock board and changes nothing. */
export function AssistantPanel() {
  return (
    <AgentPanel
      greeting={GREETING}
      keyNote="This bank is a separate website, so a key saved on Blood Bridge isn't shared here. Each site keeps its own key in its own browser tab."
    />
  );
}
