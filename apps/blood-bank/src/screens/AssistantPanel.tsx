import { AgentPanel } from "@bb/agent-kit";
import { BANK } from "../sites.js";
import { staffReport } from "../agent/staff-report.js";
import { staffReply, INTRO } from "../agent/staff.js";

/** The bank's own assistant. It reads the stock board and changes nothing. */
export function AssistantPanel() {
  return (
    <AgentPanel
      staffBank={BANK}
      greeting={INTRO}
      staffReply={staffReply}
      staffReport={staffReport}
      keyNote="This bank is a separate website, so a key saved on Blood Bridge isn't shared here. Each site keeps its own key in its own browser tab."
    />
  );
}
