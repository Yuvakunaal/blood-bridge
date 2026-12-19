export interface Receipt {
  action: string;
  status: string;
  result?: { ok?: boolean; version?: number; status?: string; reason?: string };
  error?: string;
}

export class Outcomes {
  private readonly done = new Set<string>();
  private uncertain = false;

  record(receipts: Receipt[]) {
    for (const { action, status, result } of receipts) {
      if (status === "unknown") this.uncertain = true;
      if (status !== "succeeded" || result?.ok === false) continue;
      const version = Number.isInteger(result?.version) ? ` (version ${result?.version})` : "";
      const name = action.split("#").at(-1);
      switch (name) {
        case "draft_request":
          this.done.add("The draft request is filled in" + version + ".");
          break;
        case "sign_off_request":
          this.done.add("The request was signed off" + version + ".");
          break;
        case "record_offer":
          this.done.add("The offer was recorded" + version + ".");
          break;
        case "rank_offers":
          this.done.add("The offers were ranked.");
          break;
        case "get_stock":
          this.done.add("Northgate stock was checked.");
          break;
        case "request_hold":
          this.done.add("Northgate saved a pending hold.");
          break;
        case "get_hold_status":
          this.done.add("The hold status was checked.");
          break;
        case "compatible_groups":
          this.done.add("Compatible groups were checked.");
          break;
        case "get_desk_state":
          this.done.add("The desk was checked.");
          break;
      }
    }
  }
  missingReply() {
    // Reads ("the desk was checked") are not news: only say what changed.
    const changed = [...this.done].some((f) => !f.endsWith(" checked."));
    if (!changed && !this.uncertain)
      return "I couldn't finish that reply, and nothing was changed. Please try again or rephrase.";
    return this.describe("I couldn't finish my reply. Review the result on the page.");
  }
  /** What this turn changed, in plain words, leaving out reads. */
  doneFacts() {
    return [...this.done].filter((f) => !f.endsWith(" checked."));
  }
  /** After Cancel: what this turn did, in plain words, and that nothing else ran. */
  cancelled() {
    const facts = [...this.done].filter(
      (f) => f !== "The desk was checked." && f !== "Compatible groups were checked.",
    );
    if (this.uncertain) facts.push("An action could not be confirmed. Check the page.");
    return [
      "Cancelled.",
      ...facts,
      facts.length ? "Nothing else was done." : "Nothing was changed.",
    ].join(" ");
  }
  describe(reason: string) {
    const facts = [...this.done].filter(
      (f) => f !== "The desk was checked." && f !== "Compatible groups were checked.",
    );
    if (this.uncertain)
      facts.push("An action could not be confirmed. Check the page before retrying.");
    if (!facts.length) return reason;
    if (reason.includes("timed out"))
      reason = "I couldn't finish my reply in time. You can review the result on the page.";
    return [...facts, reason].join(" ");
  }
}
