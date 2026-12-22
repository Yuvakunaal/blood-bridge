import { chatActivity } from "@bb/agent-kit";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { BANKS } from "../sites.js";
import { bridgeReader, type StatusReader } from "./hold-watch.js";
import { desk } from "./store.js";

/*
 * A hold sent to a bank has two states before its receipt arrives. While the turn that
 * sent it still runs, the bank's window is waiting for the coordinator. Once that turn is
 * over with no receipt (window lost, page reloaded), the outcome is unresolved.
 */

/** Set while the turn that sent the hold runs. Tab memory only: a reload ends the turn. */
const sent = createStore<{ open: boolean }>(() => ({ open: false }));
chatActivity.subscribe((s, before) => {
  if (before.active && !s.active) sent.setState({ open: false });
});

/** Called once the desk has recorded that a hold is going to a bank. */
export function holdSent() {
  sent.setState({ open: true });
}

export type Confirmation = "waiting" | "unresolved" | null;

export function useConfirmation(): Confirmation {
  const uncertain = useStore(desk.store, (s) => s.uncertain);
  const open = useStore(sent, (s) => s.open);
  return !uncertain ? null : open ? "waiting" : "unresolved";
}

/**
 * "Check hold status" while the bank's window is open. The chat is busy with that window,
 * so this reads the bank's own status through its bridge and only says what it found: the
 * window's receipt still records the hold.
 */
export async function checkOpenConfirmation(reader?: StatusReader): Promise<string> {
  const uncertain = desk.store.getState().uncertain;
  const bank = BANKS.find((b) => b.id === uncertain?.bankId);
  if (!uncertain || !bank) return "No confirmation is open.";
  const source = reader ?? bridgeReader();
  try {
    const found = (await source.read(bank, uncertain.requestRef)) as {
      ok?: boolean;
      missing?: boolean;
      reference?: unknown;
      requestRef?: unknown;
    };
    if (found?.ok === true && found.requestRef === uncertain.requestRef)
      return `${bank.shortName} has saved hold ${String(found.reference)}. This page updates when its window closes.`;
    if (found?.ok === false && found.missing === true)
      return `${bank.shortName} has no hold for this request yet. Confirm or cancel in its window.`;
    return `${bank.shortName} couldn't read the hold just now. Try again in a moment.`;
  } catch {
    return `${bank.shortName} isn't answering right now. Try again in a moment.`;
  } finally {
    source.close();
  }
}
