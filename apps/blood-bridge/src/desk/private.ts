/*
 * Patient details, kept only in this tab's memory (docs/blood_bridge.md, sections 7.3
 * and 11.1). Not in the desk store, not in any storage, never returned by any site
 * action and never sent to a bank. Closing or reloading the tab clears them.
 */

export interface PatientDetails {
  name: string;
  /** Hospital record number. */
  mrn: string;
}

const MAX_LENGTH = 80;

let current: PatientDetails | null = null;

export const patientPrivate = {
  /** Save the coordinator's entry. Empty fields clear the details. */
  set(details: { name?: string; mrn?: string }): void {
    const name = (details.name ?? "").trim().slice(0, MAX_LENGTH);
    const mrn = (details.mrn ?? "").trim().slice(0, MAX_LENGTH);
    current = name || mrn ? { name, mrn } : null;
  },

  get(): PatientDetails | null {
    return current ? { ...current } : null;
  },

  clear(): void {
    current = null;
  },
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A chat message with patient details taken out, before it reaches the AI model, the
 * conversation history or the Activity log: the saved name and record number, and
 * anything written like one ("MRN TEST-0001", "patient name Asha Verma").
 */
export function redactPatient(text: string): string {
  let out = text;
  const saved = patientPrivate.get();
  // Also what is typed in the form but not saved yet.
  const typed = (name: string) =>
    typeof document === "undefined"
      ? undefined
      : document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value.trim();
  const known: [string | undefined, string][] = [
    [saved?.name, "[patient name]"],
    [saved?.mrn, "[record number]"],
    [typed("patientName"), "[patient name]"],
    [typed("mrn"), "[record number]"],
  ];
  for (const [value, label] of known)
    if (value) {
      const pattern = value.split(/\s+/).map(escape).join("\\s+");
      out = out.replace(
        new RegExp(
          value.length === 1 ? "(?<![\\p{L}\\d])" + pattern + "(?![\\p{L}\\d])" : pattern,
          "giu",
        ),
        label,
      );
    }
  // Remove identifiers before names, so a second label ends the name.
  return out
    .replace(
      /\b(MRN|UHID|IP ?no\.?|CR ?no\.?|(?:medical |hospital )?record (?:no\.?|number|id)|hospital (?:no\.?|number)|reg(?:istration)? ?(?:no\.?|number))\b(\s*(?:is\s+)?[:#=-]?\s*)(?!\[)([\p{L}\d][\p{L}\d_./-]*\d[\p{L}\d_./-]*|[A-Z]{3,})/giu,
      "$1$2[record number]",
    )
    .replace(/\b(?:[a-z]{2,8}[-/]\d{3,}|(?:mrn|uhid|sch)\d{3,})\b/gi, "[record number]")
    .replace(
      /\b((?:patient(?:['’]s)?\s+name|patient\s+named|name\s+of\s+(?:the\s+)?patient|named|name|patient|pt)\b(?:\s+is\b)?(?:\s*[:=-]\s*|\s+))(?!\[)(?!(?:banks?|the|all|which|needs?|requires?|is|has|can|will|name|details|group|blood|mrn|record|with|in|at|by|for|to|receive|get|going|have|and|o|a|b|ab)\b)[\p{L}][\p{L}\p{M}'’.-]*(?:\s+(?!(?:to|for|by|and|at|in|with|needs?|requires?|has|is|mrn|uhid|record|group|blood|o|a|b|ab)\b)[\p{L}][\p{L}\p{M}'’.-]*){0,4}/giu,
      "$1[patient name]",
    );
}
