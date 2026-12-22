import { AgentPanel, installReview, chatActivity } from "@bb/agent-kit";
import { toast } from "@bb/ui";
import { useStore } from "zustand";
import { reviewSignOff, signOffReviews } from "../agent/review.js";
import { holdSent } from "../desk/confirmation.js";
import { conversation } from "../desk/conversation.js";
import { observeBankReceipts } from "../desk/bank-receipts.js";
import { redactPatient } from "../desk/private.js";
import { desk } from "../desk/store.js";
import { BANKS, originOf } from "../sites.js";
import { comparison } from "../desk/comparison.js";
import { NetworkFlow } from "./NetworkFlow.js";
import { ChatChoices } from "./ChatChoices.js";
import { SignOffDialog } from "./SignOffDialog.js";

const GREETING =
  `I can structure a red cell request, have a doctor sign it off, ask three blood banks for compatible stock once you approve, and rank the offers by code. ` +
  "For example: 2 units of O negative red cells, needed within 2 hours, urgent.";

/** The only other sites the assistant contacts. */
const PARTNERS = BANKS.map(originOf);

/** The desk's assistant, and the dialog its sign-off opens. */
export function AssistantPanel({ launcher = null }: { launcher?: HTMLDivElement | null }) {
  // Step 3 (Ask banks) is done once every bank has settled and at least one answered:
  // if all were declined or failed, Ask banks stays available to try again.
  const compared = useStore(comparison.board, (s) => {
    const replies = s.value ? Object.values(s.value.responses) : [];
    return (
      replies.length > 0 &&
      replies.every((r) => r.status !== "waiting") &&
      replies.some((r) => r.status === "answered")
    );
  });
  const status = useStore(desk.store, (s) => s.status);
  const step = status === "empty" ? 0 : status === "draft" ? 1 : compared ? 3 : 2;
  return (
    <>
      <AgentPanel
        greeting={GREETING}
        partners={PARTNERS}
        beforeHold={(origin, tool, request) => {
          const ready =
            BANKS.some(
              (b) => originOf(b) === origin.replace(/\/$/, "") && b.networkName === tool,
            ) && desk.beginWrite(tool, request);
          if (ready) holdSent();
          return ready;
        }}
        beginSearch={(reference, at) =>
          comparison.begin(chatActivity.getState().hinglish)(reference, at)
        }
        activityFlow={<NetworkFlow />}
        chatExtras={<ChatChoices />}
        consentNotSent="Not sent: patient name and record number. They stay on this page."
        deskState={desk.store.getState}
        nextStep={() => conversation.brief().answers.next}
        onTurn={(text) => {
          if (!text) desk.endTurn();
          conversation.heard(text);
        }}
        redact={redactPatient}
        onReceipts={(receipts) => observeBankReceipts(receipts)}
        onNewChat={() => conversation.clear({ chat: true })}
        demo={{
          launcher,
          start: () => {
            desk.beginDemo();
            conversation.reset();
          },
          step,
          showResult: () => {
            const results = document.getElementById("desk-offers");
            results?.focus({ preventScroll: true });
            results?.scrollIntoView({ block: "center" });
          },
        }}
        onBoot={(engine) => {
          installReview(engine, { sign_off_request: reviewSignOff });
          const consent = engine.onConsent.bind(engine);
          engine.onConsent = async (info) => {
            const before = desk.store.getState();
            if (!before.request || before.status !== "signed_off" || !before.signedOffAt)
              return "decline";
            const decision = await consent(info);
            return desk.store.getState().version === before.version ? decision : "decline";
          };
        }}
      />
      <AgentSignOff />
    </>
  );
}

/** The sign-off dialog, opened by the assistant's sign_off_request. */
function AgentSignOff() {
  const pending = useStore(signOffReviews, (s) => s.pending);
  return (
    <SignOffDialog
      open={pending !== null}
      request={pending?.request ?? null}
      technical={pending?.technical}
      onConfirm={() => {
        pending?.resolve(true);
        if (desk.getSnapshot().status === "signed_off") {
          toast.success("Request signed off", {
            description: "Group and units are locked. Banks can now be contacted.",
          });
        }
      }}
      onOpenChange={(open) => {
        if (!open) pending?.resolve(false);
      }}
    />
  );
}
