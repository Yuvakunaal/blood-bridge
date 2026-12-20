/*
 * What went wrong with the visitor's AI provider, in plain words, so the chat can say it
 * clearly: a rate limit or used-up quota, an overloaded provider, refused access, a
 * network failure or a timeout. Shared by the turn guard, the retry countdown and the
 * Northgate step, which would otherwise only see that no reply came back.
 */

export const RATE_LIMITED =
  "Your AI provider's limit was reached, so this wasn't answered. Check usage in your provider's dashboard (for example Google AI Studio or OpenRouter), or switch key in AI model settings.";
export const OVERLOADED =
  "AI provider overloaded (HTTP 503). It could not take the request right now. Wait a minute, then try again.";
export const DENIED =
  "AI provider denied access (HTTP 401 or 403). Check the key and the model in AI model settings.";
export const NETWORK =
  "Network connection failed. Check your connection, the provider URL and browser access (CORS).";
export const TIMEOUT = "The request timed out. Please try again.";

/** The plain message for a provider problem named in some text, if there is one. */
export function providerProblem(text: string): string | undefined {
  if (/\b429\b|rate.?limit|quota|exhausted|too many requests/i.test(text)) return RATE_LIMITED;
  if (/\b503\b|overloaded|unavailable/i.test(text)) return OVERLOADED;
  if (/\b40[13]\b|denied access|unauthori[sz]ed|forbidden|invalid api key/i.test(text))
    return DENIED;
  if (/cors|network connection failed|failed to fetch|load failed/i.test(text)) return NETWORK;
  if (/timed out|timeout|took too long/i.test(text)) return TIMEOUT;
}

/**
 * A provider problem as the chat shows it: the first sentence bold as a headline, then
 * what to do. With a context ("Northgate couldn't be asked") and what it means after.
 */
export function providerAlert(message: string, lead = "", after = "") {
  const [head, ...rest] = message.split(/(?<=\.)\s+/);
  return `**${lead}${head}**\n\n${[...rest, after].filter(Boolean).join(" ")}`;
}

/** Whether a message is one of the provider problems above. */
export function isProviderProblem(message: string) {
  return [RATE_LIMITED, OVERLOADED, DENIED, NETWORK].includes(message);
}

/** What the chat says while it waits for a busy provider: no numbers, no timer. */
export function waitingText() {
  return "The AI provider is busy. Trying again…";
}

/*
 * The runtime's own stops that the spec requires to be visible (section 6, "Stop an
 * invalid network, a composition cycle, an over-budget request, and a denied origin with
 * visible errors"), plus a loop that used all its steps. They are shown as the runtime
 * words them and never replaced by a generic message. They hold no key and no chat text.
 */
const RUNTIME_STOP = new RegExp(
  [
    // A denied origin.
    String.raw`Policy: \S+ is not in \S+ allowed_peers; refusing to contact it\.`,
    // An invalid network.
    String.raw`Network '[^']*' \([^)]*\) failed validation: [^\n]*`,
    String.raw`No published network named '[^']*' at \S+; refusing to run a different network\.`,
    String.raw`Agent-network link '[^']*' is unresolved\.[^\n]*`,
    String.raw`The caller has no active LLM router to use for this peer network\.`,
    // A composition cycle.
    String.raw`composition cycle detected: [^\n]*`,
    String.raw`composition depth limit \(\d+\) exceeded`,
    // An over-budget request (partner calls, agent calls, time, call chain) and a loop.
    String.raw`Skipped [^:\n]+: [^\n]*?\.(?= Continue with available results|$)`,
    String.raw`Agent \S+ used all \d+ of its steps on tool calls and gave no answer\.`,
  ].join("|"),
);

/** The runtime's visible stop named in some text, as the runtime worded it, if any. */
export function runtimeStop(text: string): string | undefined {
  return RUNTIME_STOP.exec(text)?.[0].trim();
}
