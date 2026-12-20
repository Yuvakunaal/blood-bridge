// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { CONSENT_WHY, installReview, installWindowWhy, showExactRequest } from "../src/review.js";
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

describe("7: each reserve confirmation says in one line why it is needed", () => {
  it("the consent card (Allow): approval before each contact", () => {
    document.body.innerHTML = `<div id="ns-msgs"><div class="ns-msg bot ns-consent">
      <div class="ns-consent-title">Contact <b>Northgate</b>?</div>
      <div class="ns-consent-actions"><button data-d="allow">Allow</button></div></div></div>`;
    showExactRequest({ kind: "network", requestText: "Hold 2 units of O− red cells…" });
    expect(CONSENT_WHY).toBe(
      "Asked because this page contacts another site only with your approval, each time.",
    );
    expect(document.querySelectorAll(".bb-consent-why")).toHaveLength(1);
    expect(document.querySelector(".bb-consent-why")!.textContent).toBe(CONSENT_WHY);
    // With no request text, the line still shows, once.
    document.body.innerHTML = `<div id="ns-msgs"><div class="ns-msg bot ns-consent">
      <div class="ns-consent-actions"><button data-d="allow">Allow</button></div></div></div>`;
    showExactRequest({ kind: "network" });
    showExactRequest({ kind: "network" });
    expect(document.querySelectorAll(".bb-consent-why")).toHaveLength(1);
  });

  it("the runtime's Open message: the partner's own window, opened by a click", async () => {
    document.body.innerHTML = `<div id="agent-app"><div id="ns-msgs"></div></div>`;
    installWindowWhy(document.getElementById("agent-app")!);
    const msgs = document.getElementById("ns-msgs")!;
    msgs.insertAdjacentHTML(
      "beforeend",
      `<div class="ns-msg bot ns-consent ns-action-window">
        <div class="ns-consent-title"><b>Northgate Blood Centre</b> will open its own window, so you can check and finish this there.</div>
        <div class="ns-consent-actions"><button data-d="open">Open Northgate Blood Centre</button></div></div>`,
    );
    await new Promise((r) => setTimeout(r, 0));
    const why = msgs.querySelectorAll(".bb-consent-why");
    expect(why).toHaveLength(1);
    expect(why[0]!.textContent).toBe(
      "Asked because Northgate Blood Centre saves this on its own site, in its own window, and your browser opens that window only from your click.",
    );
    expect(why[0]!.nextElementSibling?.className).toBe("ns-consent-actions");
  });
});
