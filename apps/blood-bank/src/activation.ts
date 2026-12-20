/**
 * Whether a press came from a person: a click or key press the browser itself delivered.
 * A script's button.click(), dispatchEvent or requestSubmit() makes an untrusted event
 * with no user activation, so it saves, approves and rejects nothing. Holds are written
 * only from these presses in the page. A program that calls the API directly is outside
 * this check: the staff page has no sign-in (docs/plan-m2.md, Known limits).
 */
export function pressedByPerson(event: { isTrusted: boolean }): boolean {
  if (!event.isTrusted) return false;
  const activation = (
    globalThis.navigator as { userActivation?: { isActive: boolean } } | undefined
  )?.userActivation;
  return activation ? activation.isActive : true;
}
