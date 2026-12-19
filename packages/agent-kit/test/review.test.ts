// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { installReview, showExactRequest } from "../src/review.js";
import type { ReviewItem, RuntimeEngine } from "../src/runtime-types.js";

const own = (action: string, args: Record<string, unknown> = {}): ReviewItem => ({
  action,
  origin: location.origin,
  effect: "irreversible",
  arguments: args,
});

function setup() {
  const runtimeDialog = vi.fn(async () => true);
  const engine = { onActionConfirm: runtimeDialog } as unknown as RuntimeEngine;
  const pageDialog = vi.fn(async () => false);
  installReview(engine, { sign_off_request: pageDialog });
  return { engine, runtimeDialog, pageDialog };
}

describe("which dialog confirms an action", () => {
  it("this page's own sign-off opens the page's dialog, not the runtime's", async () => {
    const { engine, runtimeDialog, pageDialog } = setup();
    await expect(
      engine.onActionConfirm([own("sign_off_request", { expectedVersion: 1 })]),
    ).resolves.toBe(false);
    expect(pageDialog).toHaveBeenCalledWith(own("sign_off_request", { expectedVersion: 1 }));
    expect(runtimeDialog).not.toHaveBeenCalled();
  });

  it("a partner's action with the same name gets the runtime's dialog, which names its origin", async () => {
    const { engine, runtimeDialog, pageDialog } = setup();
    const partner = { ...own("sign_off_request"), origin: "http://localhost:8081" };
    await engine.onActionConfirm([partner]);
    expect(runtimeDialog).toHaveBeenCalledWith([partner]);
    expect(pageDialog).not.toHaveBeenCalled();
  });

  it("a chat form that bundles the sign-off with other actions runs nothing", async () => {
    const { engine, runtimeDialog, pageDialog } = setup();
    await expect(
      engine.onActionConfirm([own("sign_off_request"), own("draft_request")]),
    ).rejects.toThrow("Nothing ran");
    expect(runtimeDialog).not.toHaveBeenCalled();
    expect(pageDialog).not.toHaveBeenCalled();
  });

  it("the page's refusal reaches the agent and no dialog opens", async () => {
    const runtimeDialog = vi.fn(async () => true);
    const engine = { onActionConfirm: runtimeDialog } as unknown as RuntimeEngine;
    installReview(engine, {
      sign_off_request: async () => {
        throw new Error("There is no request to sign off yet.");
      },
    });
    await expect(engine.onActionConfirm([own("sign_off_request")])).rejects.toThrow(
      "There is no request",
    );
    expect(runtimeDialog).not.toHaveBeenCalled();
  });
});

describe("the consent card shows exactly what is sent", () => {
  function card() {
    document.body.innerHTML = `<div id="ns-msgs"><div class="ns-msg bot ns-consent">
      <div class="ns-consent-title">Contact <b>Northgate</b> on your behalf?</div>
      <div class="ns-consent-req">short quote</div>
      <div class="ns-consent-actions"><button data-d="allow">Allow</button></div></div></div>`;
  }

  it("adds the whole message, word for word, and what is never sent", () => {
    card();
    const long = "Red cells O−: units, earliest expiry and last update? ".repeat(4).trim();
    expect(long.length).toBeGreaterThan(140);
    showExactRequest(
      { kind: "network", peerLabel: "Northgate Blood Centre", requestText: long },
      "Not sent: patient name and record number.",
    );
    const exact = document.querySelector(".bb-consent-exact")!;
    expect(exact.querySelector(".bb-consent-text")!.textContent).toBe(long);
    expect(exact.textContent).toContain("Sends exactly this to Northgate Blood Centre:");
    expect(exact.textContent).toContain("Not sent: patient name and record number.");
    // Above the buttons, added once.
    expect(exact.nextElementSibling?.className).toBe("ns-consent-actions");
    showExactRequest({ kind: "network", requestText: long });
    expect(document.querySelectorAll(".bb-consent-exact")).toHaveLength(1);
  });

  it("text is set as text, never as markup", () => {
    card();
    showExactRequest({ kind: "network", requestText: "<img src=x onerror=alert(1)>" });
    expect(document.querySelector(".bb-consent-text img")).toBeNull();
  });
});
