import type { BloodGroup } from "./groups.js";

/**
 * Red-cell donors allowed for each patient group, in order of preference
 * (docs/blood_bridge.md, section 10.1). The first entry is always the patient's own group.
 *
 * Rh-negative patients get only Rh-negative units in this product. Emergency exceptions
 * are a clinician's decision and are out of scope.
 */
const DONORS_BY_RECIPIENT: Readonly<Record<BloodGroup, readonly BloodGroup[]>> = Object.freeze({
  "O-": Object.freeze(["O-"]),
  "O+": Object.freeze(["O+", "O-"]),
  "A-": Object.freeze(["A-", "O-"]),
  "A+": Object.freeze(["A+", "A-", "O+", "O-"]),
  "B-": Object.freeze(["B-", "O-"]),
  "B+": Object.freeze(["B+", "B-", "O+", "O-"]),
  "AB-": Object.freeze(["AB-", "A-", "B-", "O-"]),
  "AB+": Object.freeze(["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"]),
} satisfies Record<BloodGroup, readonly BloodGroup[]>);

/** Donor groups a patient may receive red cells from, most preferred first. */
export function donorsFor(recipient: BloodGroup): readonly BloodGroup[] {
  return DONORS_BY_RECIPIENT[recipient];
}

/** True when red cells of `donor` may be given to a patient of group `recipient`. */
export function isCompatible(recipient: BloodGroup, donor: BloodGroup): boolean {
  return DONORS_BY_RECIPIENT[recipient].includes(donor);
}

/**
 * Where `donor` sits in the patient's preference list: 0 for an exact match, 1 for the
 * first substitute, and so on. -1 when the donor is not compatible.
 */
export function preferenceIndex(recipient: BloodGroup, donor: BloodGroup): number {
  return DONORS_BY_RECIPIENT[recipient].indexOf(donor);
}
