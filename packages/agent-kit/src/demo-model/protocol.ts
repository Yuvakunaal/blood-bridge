export const steps = [
  "Draft an urgent request for 2 units of O-negative red cells in two hours.",
  "Sign off the draft.",
  "Ask banks for compatible stock and compare their replies.",
] as const;
export const prefix = "Scripted demo: ";
export const offScript =
  prefix + "I can only follow the guided steps here. Add your own AI key to ask anything.";
export const stockQuery = "O− red cells: units, earliest expiry and last update?";
/** Each bank's front agent writes one sentence from its stock checker's result. */
export const bankFacts = "Stock checker result for ";
export const reviewQuery = "Review the current draft for sign-off.";
export interface Message {
  role: string;
  content: string;
  name?: string;
}
export interface Input {
  messages: Message[];
  tools?: { function: { name: string } }[];
}
export type Reply = string | { name: string; args: Record<string, unknown> };
export function call(name: string, args: Record<string, unknown> = {}): Reply {
  return { name, args };
}

// Each request carries the current turn. No conversation or credentials are cached.
export function receipt<T>(message?: Message): T | undefined {
  if (!message) return;
  try {
    const value = JSON.parse(message.content);
    if (value.status === "succeeded" && value.result?.ok !== false) return value.result;
  } catch {
    /* Declines and tool errors can be plain text. */
  }
  return;
}
