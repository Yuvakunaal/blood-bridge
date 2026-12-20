import type { Receipt } from "./outcomes.js";

// Only successful, current-turn reads can supply figures. Never scrape the prompt,
// a previous assistant answer, the transport envelope or timing metadata.
export function supportedFigures(text: string, reads: Receipt[]) {
  const numbers = new Set<number>(),
    times = new Set<string>(),
    references = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "number") numbers.add(value);
    else if (typeof value === "string") {
      if (/^(NGH|BB)-[A-Z0-9]+$/.test(value)) references.add(value);
      const date = value.match(/^(\d{4})-(\d\d)-(\d\d)(?: (\d\d:\d\d))?$/);
      if (date) {
        for (const part of date.slice(1, 4)) numbers.add(Number(part));
        if (date[4]) times.add(date[4]);
      }
    } else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  for (const r of reads) if (r.status === "succeeded" && r.result?.ok) visit(r.result);
  for (const [token] of text.matchAll(/\b(?:NGH|BB)-[A-Z0-9]+|\d{1,2}:\d{2}|\d+(?:\.\d+)?/gi)) {
    if (
      token.includes("-")
        ? !references.has(token.toUpperCase())
        : token.includes(":")
          ? !times.has(token)
          : !numbers.has(Number(token))
    )
      return false;
  }
  return true;
}
