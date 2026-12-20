import {
  chatActivity,
  postNote,
  toHinglish,
  type PageReview,
  type ReviewItem,
} from "@bb/agent-kit";
import type { DeskRequest } from "@bb/schemas";
import { createStore } from "zustand/vanilla";
import { conversation } from "../desk/conversation.js";
import { desk } from "../desk/store.js";

/*
 * The confirmation for the assistant's sign_off_request. It opens the same dialog as the
 * page's own Sign off button (screens/SignOffDialog.tsx), and only the dialog's confirm
 * button signs off. The desk's read-only check runs first: when it refuses, no dialog
 * opens and the agent gets the desk's reason.
 */

export interface PendingSignOff {
  request: DeskRequest;
  /** The exact call, for "Technical details": action, origin and arguments. */
  technical: string;
  resolve: (confirmed: boolean) => void;
}

export const signOffReviews = createStore<{ pending: PendingSignOff | null }>()(() => ({
  pending: null,
}));

export const reviewSignOff: PageReview = (item: ReviewItem) => {
  const check = desk.checkSignOff(item.arguments.expectedVersion);
  if (!check.ok) throw new Error(check.reason);
  // One read-back line in the chat, then the real dialog.
  const readBack = conversation.readBack(check.request);
  postNote(chatActivity.getState().hinglish ? toHinglish(readBack) : readBack);
  return new Promise<boolean>((resolve) => {
    signOffReviews.setState({
      pending: {
        request: check.request,
        technical: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
        resolve: (confirmed) => {
          signOffReviews.setState({ pending: null });
          resolve(confirmed);
        },
      },
    });
  });
};
