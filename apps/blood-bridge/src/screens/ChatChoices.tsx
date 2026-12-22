import { chatActivity, continuePlan, postExchange, sendAsVisitor, toHinglish } from "@bb/agent-kit";
import { holdable } from "@bb/blood-rules";
import { Button } from "@bb/ui";
import { useStore } from "zustand";
import { conversation } from "../desk/conversation.js";
import { comparison, comparisonRank } from "../desk/comparison.js";
import { desk } from "../desk/store.js";
import { BANKS } from "../sites.js";

/** When no bank or split covers the request: one step per bank that can hold part of it. */
function partialHolds() {
  const board = comparison.board.getState().value;
  if (
    !board?.remaining ||
    board.limited ||
    Object.values(board.responses).some((r) => r.status === "waiting")
  )
    return [];
  const rank = comparisonRank(board, new Date());
  if (rank.recommendation) return [];
  return holdable(rank)
    .slice(0, 2)
    .map((l) => `Reserve ${l.units} at ${BANKS.find((b) => b.id === l.bankId)!.shortName}`);
}

/*
 * Just above the chat input: what is understood so far, the answers to the desk's open
 * question, or the next steps that fit the desk's state. A clicked answer is applied in
 * code and saves when nothing else needs asking: no model call. A next step is sent as
 * an ordinary message. All hide while a turn runs, so nothing is sent twice.
 */
export function ChatChoices() {
  const question = useStore(conversation.store, (s) => s.question);
  const pending = useStore(conversation.store, (s) => s.pending);
  const queued = useStore(conversation.store, (s) => s.queued);
  const deskStatus = useStore(desk.store, (s) => s.status);
  const { active, demo, hinglish } = useStore(chatActivity);
  // Only the chat text changes. Buttons keep the same label and action ID.
  const say = (text: string) => (hinglish ? toHinglish(text) : text);

  // Re-render when the desk changes, so the next steps follow it: a hold that a bank's
  // receipt records after the turn ended swaps Reserve for Check hold status.
  useStore(
    desk.store,
    (s) => `${s.status}:${s.offers.length}:${s.hold?.reference ?? ""}:${s.hold?.status ?? ""}`,
  );
  const unresolved = useStore(desk.store, (s) => !!s.uncertain);
  if (active) return null;
  // The guided demo has its own buttons, and its script answers only its own steps.
  const compared = !!comparison.board.getState().value;
  const steps = demo
    ? []
    : unresolved || desk.store.getState().holds.length > 1
      ? ["Check hold status", "Ask banks", "Start a new request"]
      : compared && !desk.store.getState().hold
        ? [...partialHolds(), "Ask banks", "Why this bank?", "Start a new request"].slice(0, 3)
        : conversation.nextSteps();
  // The second request of a two-request message, once the first is signed off.
  const next = !question && queued && deskStatus !== "draft" ? queued : undefined;
  if (!question && !pending && !steps.length && !next) return null;

  const choose = (id: string, label: string) => {
    const outcome = conversation.choose(id);
    postExchange(label, say(outcome.message));
    // "Draft…, sign it off and ask Northgate", stopped by this question: go on.
    if (outcome.saved) continuePlan();
    else if (!("ask" in outcome && outcome.ask) && !("typed" in outcome))
      chatActivity.setState({ followUp: null });
  };

  return (
    <div className="border-t border-line px-4 py-3">
      {pending ? (
        <p aria-live="polite" className="font-mono text-xs text-muted" data-testid="chat-sofar">
          {say(conversation.sofar(pending))}
        </p>
      ) : null}
      {question ? (
        <div
          role="group"
          aria-label={`Answers: ${question.question}`}
          className={`flex flex-wrap gap-2${pending ? " mt-2" : ""}`}
        >
          {question.choices.map((choice) => (
            <Button key={choice.id} size="sm" onClick={() => choose(choice.id, choice.label)}>
              {choice.label}
            </Button>
          ))}
        </div>
      ) : next ? (
        <div role="group" aria-label="Waiting request" className="flex flex-wrap gap-2">
          <Button
            size="sm"
            data-testid="chat-queued"
            onClick={() => {
              const text = conversation.startQueued();
              if (text) sendAsVisitor(text);
            }}
          >
            Start the next request: {next}
          </Button>
        </div>
      ) : steps.length ? (
        <div
          role="group"
          aria-label="Suggested next steps"
          data-testid="chat-chips"
          className={`flex flex-wrap gap-2${pending ? " mt-2" : ""}`}
        >
          {steps.map((text) => (
            <Button
              key={text}
              size="sm"
              variant="ghost"
              className="border border-line text-muted hover:text-fg"
              onClick={() => sendAsVisitor(text)}
            >
              {text}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
