import { startWaiting } from "./plain-activity.js";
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
    const answered = startWaiting();
    let confirmed: boolean;
    try {
      confirmed =
        items.length === 1 && own(items[0]!)
          ? await reviews[items[0]!.action]!(items[0]!)
          : await defaultReview(items);
    } finally {
      answered();
    }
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
    const answered = startWaiting();
    let decision: ConsentAnswer;
    try {
      decision = await answer;
    } finally {
      answered();
    }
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
  if (!card || !actions || card.querySelector(".bb-consent-exact, .bb-consent-why")) return;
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
  // Why this step: the spec's consent rule, approval before each contact with another site.
  const why = document.createElement("div");
  why.className = "bb-consent-why";
  why.textContent = CONSENT_WHY;
  if (exact.childElementCount) {
    exact.append(why);
    actions.before(exact);
  } else actions.before(why);
}

/** Said on the consent card: why the visitor is asked. */
export const CONSENT_WHY =
  "Allow once, or choose Always allow for this site until you reload this tab.";

/** Said under the runtime's "Open <partner>" message: why a window opens. */
export function windowWhy(partner: string) {
  return `Asked because ${partner} saves this on its own site, in its own window, and your browser opens that window only from your click.`;
}

/**
 * The runtime asks in the chat before a partner's window opens (runtime/ui.js,
 * setActionWindowPrompt). Each such message gets one line saying why it is needed.
 */
export function installWindowWhy(mount: HTMLElement): void {
  const msgs = mount.querySelector("#ns-msgs");
  if (!msgs) return;
  const add = () => {
    for (const card of msgs.querySelectorAll(".ns-action-window:not(:has(.bb-consent-why))")) {
      const actions = card.querySelector(".ns-consent-actions");
      if (!actions) continue;
      const partner =
        card.querySelector(".ns-consent-title b")?.textContent?.trim() || "The partner";
      const why = document.createElement("div");
      why.className = "bb-consent-why";
      why.textContent = windowWhy(partner);
      actions.before(why);
    }
  };
  new MutationObserver(add).observe(msgs, { childList: true });
  add();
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
