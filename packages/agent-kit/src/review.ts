import type { ConsentAnswer, ConsentInfo, ReviewItem, RuntimeEngine } from "./runtime-types.js";

/*
 * The page's own confirmation dialogs and consent-card focus, following the skill's
 * templates/site.js: this page's irreversible actions get the page's own dialog, built
 * to docs/design.md; anything else, such as a partner's action, gets the runtime's.
 */

/** Opens this page's dialog for one of its own actions. Throw the site's reason to refuse. */
export type PageReview = (item: ReviewItem) => Promise<boolean>;

export function installReview(engine: RuntimeEngine, reviews: Record<string, PageReview>): void {
  const defaultReview = engine.onActionConfirm.bind(engine);
  const own = (item: ReviewItem) =>
    item.origin === location.origin && Object.hasOwn(reviews, item.action);

  engine.onActionConfirm = async (items) => {
    // A chat form that bundles one of this page's dialog actions with others would skip
    // its check and its details, so nothing runs.
    if (items.length > 1 && items.some(own)) {
      throw new Error(
        "Nothing ran. Signing off needs its own confirmation: ask for it on its own.",
      );
    }
    const confirmed =
      items.length === 1 && own(items[0]!)
        ? await reviews[items[0]!.action]!(items[0]!)
        : await defaultReview(items);
    keepFocusInChat();
    return confirmed;
  };
}

/** Focus the consent card's title while it waits, then put focus back in the chat. */
/**
 * Close the Activity drawer. It is a modal dialog: while it is open the rest of the page
 * is inert, and a click on a sign-off dialog or consent card would land on its backdrop.
 */
export function closeActivity(): void {
  const drawer = document.querySelector<HTMLDialogElement>("dialog#assistant-activity");
  if (drawer?.open) drawer.close();
}

export function installConsentFocus(engine: RuntimeEngine, notSent?: string): void {
  const defaultConsent = engine.onConsent.bind(engine);
  engine.onConsent = async (info: ConsentInfo): Promise<ConsentAnswer> => {
    closeActivity();
    const answer = defaultConsent(info);
    showExactRequest(info, notSent);
    focusConsentCard();
    const decision = await answer;
    keepFocusInChat();
    return decision;
  };
}

/**
 * The runtime's card quotes only the first 140 characters of the message. The partner
 * receives the whole message, so the card shows all of it, word for word, and what is
 * never sent.
 */
export function showExactRequest(info: ConsentInfo, notSent?: string): void {
  const cards = document.querySelectorAll("#ns-msgs .ns-consent");
  const card = cards[cards.length - 1];
  const actions = card?.querySelector(".ns-consent-actions");
  if (!card || !actions || card.querySelector(".bb-consent-exact")) return;
  const exact = document.createElement("div");
  exact.className = "bb-consent-exact";
  if (info.requestText) {
    const label = document.createElement("div");
    label.className = "bb-consent-label";
    label.textContent = `Sends exactly this to ${info.peerLabel ?? info.peerOrigin ?? "the partner"}:`;
    const text = document.createElement("blockquote");
    text.className = "bb-consent-text";
    text.textContent = info.requestText;
    exact.append(label, text);
  }
  if (notSent) {
    const note = document.createElement("div");
    note.className = "bb-consent-label";
    note.textContent = notSent;
    exact.append(note);
  }
  if (exact.childElementCount) actions.before(exact);
}

function focusConsentCard(): void {
  const cards = document.querySelectorAll("#ns-msgs .ns-consent");
  const card = cards[cards.length - 1];
  const title = card?.querySelector<HTMLElement>(".ns-consent-title");
  if (!card || !title) return;
  card.setAttribute("role", "group");
  // The runtime's title starts with an emoji; the name read aloud leaves it out.
  const name = (title.textContent ?? "").replace(/^\p{Extended_Pictographic}\s*/u, "").trim();
  card.setAttribute("aria-label", name || "Contact a partner site?");
  // Someone typing in the page's own form keeps focus, and their keystrokes.
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest("#agent-app")) return;
  // A title cannot be activated, so a stray Enter answers nothing.
  title.tabIndex = -1;
  title.focus();
}

/** Dialogs and answered cards can leave focus on the page body; put it back in the chat. */
export function keepFocusInChat(): void {
  if (document.activeElement === document.body || document.activeElement === null) {
    document.querySelector<HTMLElement>("#ns-input")?.focus();
  }
}
