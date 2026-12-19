// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { reviewSignOff, signOffReviews } from "../src/agent/review.js";
import { desk } from "../src/desk/store.js";

const item = (expectedVersion: unknown) => ({
  action: "sign_off_request",
  origin: "http://127.0.0.1:8090",
  effect: "irreversible" as const,
  arguments: { expectedVersion },
});

afterEach(() => {
  signOffReviews.getState().pending?.resolve(false);
  desk.newRequest();
});

describe("the assistant's sign-off review", () => {
  it("refuses with the desk's reason, and opens no dialog, when there is nothing to sign off", () => {
    desk.newRequest();
    expect(() => reviewSignOff(item(0))).toThrow("There is no request to sign off yet");
    expect(signOffReviews.getState().pending).toBeNull();
  });

  it("refuses a stale version without opening the dialog", () => {
    const draft = desk.draftRequest({
      group: "O-",
      units: 2,
      neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      urgency: "urgent",
    });
    expect(draft.ok).toBe(true);
    expect(() => reviewSignOff(item(99))).toThrow("The request changed since it was read");
    expect(signOffReviews.getState().pending).toBeNull();
  });

  it("opens the dialog with the request and the exact call, and resolves with the doctor's answer", async () => {
    const draft = desk.draftRequest({
      group: "A pos",
      units: 3,
      neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      urgency: "emergency",
    });
    const version = draft.ok ? draft.version : -1;
    document.body.innerHTML = '<div id="ns-msgs"></div>';
    const answer = reviewSignOff(item(version));
    const pending = signOffReviews.getState().pending!;
    // The read-back line is in the chat before the dialog's answer.
    const note = document.querySelector("#ns-msgs .ns-msg.bot.bb-note")!;
    expect(note.textContent).toMatch(
      /^Signing off: A\+, 3 units red cells, Emergency, needed by .+ \(in 1 h\)\. Patient details stay on this page\.$/,
    );
    expect(pending.request).toMatchObject({ recipient: "A+", units: 3, urgency: "emergency" });
    expect(pending.technical).toContain(`sign_off_request on http://127.0.0.1:8090 (irreversible)`);
    expect(pending.technical).toContain(`"expectedVersion": ${version}`);
    pending.resolve(true);
    await expect(answer).resolves.toBe(true);
    expect(signOffReviews.getState().pending).toBeNull();
    // The review only asks: the runtime then runs the action, which signs off.
    expect(desk.getSnapshot().status).toBe("draft");
  });
});
