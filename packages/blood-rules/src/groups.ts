/**
 * The eight standard ABO/RhD blood groups.
 *
 * Values use an ASCII hyphen ("O-") so that they are easy to type in tool arguments and
 * JSON. Screens show them with a true minus sign through {@link formatGroup}.
 */
export const BLOOD_GROUPS = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"] as const;

export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export type AboGroup = "O" | "A" | "B" | "AB";
export type RhD = "+" | "-";

export function isBloodGroup(value: unknown): value is BloodGroup {
  return typeof value === "string" && (BLOOD_GROUPS as readonly string[]).includes(value);
}

export function aboOf(group: BloodGroup): AboGroup {
  return group.slice(0, -1) as AboGroup;
}

export function rhOf(group: BloodGroup): RhD {
  return group.slice(-1) as RhD;
}

/** "O-" -> "O−" (U+2212 minus sign), for display only. */
export function formatGroup(group: BloodGroup): string {
  return group.endsWith("-") ? `${group.slice(0, -1)}−` : group;
}

/** "an A+", "an O−", "a B+", "an AB−": the group with its article, for sentences. */
export function withArticle(group: BloodGroup): string {
  return `${group.startsWith("B") ? "a" : "an"} ${formatGroup(group)}`;
}
