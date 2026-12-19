/*
 * What went wrong with the visitor's AI provider, in plain words, so the chat can say it
 * clearly: a rate limit or used-up quota, an overloaded provider, refused access, a
 * network failure or a timeout. Shared by the turn guard, the retry countdown and the
 * Northgate step, which would otherwise only see that no reply came back.
 */

export const RATE_LIMITED =
  "AI provider rate limit reached (HTTP 429). Check your provider’s quota and reset time before trying again.";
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

export interface LimitedBy {
  provider: string;
  model: string;
}

/** Said under a message that went unanswered because the provider's limit was reached. */
export const NOT_ANSWERED =
  "Not answered: the AI provider's limit was reached. Send it again when the countdown ends.";

/** The note under the unanswered message: what happened, which provider, what to do. */
export function notAnsweredNote(by?: LimitedBy, done: string[] = []) {
  return [
    NOT_ANSWERED,
    by
      ? `${by.provider} (${by.model}) hit its limit. To keep going now, switch to another key in AI model settings.`
      : "To keep going now, switch to another key in AI model settings.",
    ...(done.length ? [`Done before the limit: ${done.join(" ")}`] : []),
  ].join(" ");
}

/** The retry countdown's words for each status. */
export function waitingText(seconds: number, status?: number, by?: LimitedBy) {
  if (status === 429 && by)
    return `${by.provider} (${by.model}) rate limit reached (429). Trying again in ${seconds} s`;
  if (status === 429) return `AI provider rate limit reached (429). Trying again in ${seconds} s`;
  if (status === 503) return `AI provider overloaded (503). Trying again in ${seconds} s`;
  return `Waiting for the AI provider, trying again in ${seconds} s`;
}
