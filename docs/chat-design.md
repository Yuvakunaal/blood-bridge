# Blood Bridge chat design

The desk assistant works like an experienced transfusion coordinator beside the doctor:
it notices when something does not add up, asks one short question at a time, reads back
before anything that cannot be undone, and remembers the conversation. **Code decides;
the model explains.** Every safety check, question and state change below runs in page
code (`packages/blood-rules`, the desk store, `packages/agent-kit`), never only in the
prompt. The runtime (`agentic-web`, `runtime/ui.js`) is not edited: everything is built
around it.

## Conversation states (desk store, tab memory, no patient details)

| State | Meaning | What can happen next |
| --- | --- | --- |
| `empty` | No request yet | Draft (fields may arrive over several turns) |
| `collecting` | A pending draft is missing fields or has an open question | Answer the question (chip or typed), correct, cancel |
| `draft` | Saved draft, version N | Correct (version N+1), sign off, start over |
| `signing` | Sign-off dialog open | Confirm (signed) or decline (stays `draft`) |
| `signed_off` | Locked request | Ask Northgate, new request with changes |
| `asking` | Consent card or partner call running | Allow, decline, cancel |
| `ranked` | Offers recorded and ranked by code | Why questions, new request |

The pending draft (`pending`) holds the fields understood so far, the open question and
the checks the doctor has accepted. It lives beside the saved request and is shown as
**So far: A−, 2 units, needed by ?**.

## Checks before saving a draft (code, 0 model calls)

`packages/blood-rules/src/request-checks.ts` runs on every draft attempt, after the
existing hard rules (`validateRequest`). If one fires, nothing is saved: the desk returns
the check's id, a plain question and 2 or 3 choices. Choosing a chip applies the choice in
code and saves. A typed answer goes through the model, which passes the check id back in
`confirm` or sends the new value.

| Id | Fires when | Choices |
| --- | --- | --- |
| `missing_group`, `missing_units`, `missing_time`, `missing_urgency` | A field is still unknown (one question per message, in this order) | Sensible picks, e.g. Within 1 hour / Tonight 23:00 / Pick a time |
| `urgency_time` | Emergency needed more than 6 h away, or Routine needed within 2 h | Keep as Emergency / Change to Urgent / Change the time |
| `time_past` | The time said is in the past, such as "yesterday 5 pm" or "8 am today" after 08:00. Refused before anything else is asked, and not kept | Within 1 hour / Tonight 23:00 / Pick a time |
| `time_tomorrow` | A clock time with no day that has passed today, such as "5 PM" after 17:00. Nothing is saved until the coordinator says yes, which code reads | Yes, tomorrow at 5 PM / Pick another time |
| `time_soon` | Needed by is less than 30 min away | Keep this time / Change the time |
| `time_ambiguous` | "at 9" with no AM or PM, or "tomorrow" between 23:00 and 01:00 | 09:00 / 21:00 (or the two dates) |
| `units_unusual` | 0 units or more than 10: refused first, as written, and not kept. More than 4: asked | Amounts from 1 to 10 / Keep N units |
| `group_changed` | Group differs from the previous request in this chat | Yes, new patient / Keep previous group |
| `date_far` | Needed more than 7 days ahead | Keep this date / Change the time |

An accepted check is not asked again for the same values. Changing the value it was about
re-opens it.

## Turn flow and who does what

| Step | Code | Model |
| --- | --- | --- |
| Understand the message | `TurnPlan` sorts every message into one path, in any wording: stop, sign-off, stock, bank list, a written answer, who-can-donate, or a draft | Reads the desk first, then turns free text into tool arguments |
| Wait, cancel, start over | After the first desk read, code calls `stop_request`. Cancel drops an open question first; a draft is cancelled at once; a signed-off request asks "Cancel the request / Keep it" | None |
| Status, next step, help, why | Written by the desk's code (`brief().answers`) from its own state, relayed as they are | None |
| Who can donate to X | Code calls `compatible_groups` and writes the answer from blood-rules | None |
| Change after sign-off | Code sends the named fields to `draft_request`; the desk offers "Start a new request with these changes / Keep" | None |
| Draft and checks | Merge into the pending draft, run checks, save, compute "Units 2 → 3" | None, unless the answer was typed |
| Question to the doctor | Wording, choices and chips come from code | None |
| Sign-off | Read-back line, then the page's real dialog | Asks for sign-off when the doctor says so |
| Northgate | Requires `signed_off` (code), shows the plan, consent card shows the exact request | Writes the request text |
| Offers and ranking | `blood-rules` ranks; replies built from the result, and "why" lists the ranking's own reasons | None |
| Stock questions | Most, fewest, expiring first, low, out, total, freshest: computed from Northgate's rows. Within 5 minutes a follow-up reuses its last reply, with no new contact | None |
| State questions | Desk state carries status, times "Sun 20 Dec, 21:04 (in 47 h)", ranking reasons | Answers from that data, never memory |
| Next steps | Chips from the desk state, only steps allowed now | None |

Multi-step asks ("draft it, sign off and ask Northgate") show a plan line, run in order,
and stop at each card. A decline stops the rest and the reply says what was done.

"I didn't save a draft" appears only when the model's reply claims a change that was not
saved, or the model says nothing. An answer or a question of its own is shown as it is.

The version people see is the draft number of this request (1, 2, …); it starts again
for each request. The store's own `version` still guards sign-off against changes.

The model proposes and code decides (`spoken-units.ts`, `spoken-time.ts`). Units and
times come from the coordinator's own message, in English, Hinglish or Hindi script: a
number the model dropped, cut to 10 or carried over from an earlier turn is not used, and
the model never picks a date. A day with no hour ("tomorrow") asks for the hour. A clock
time with no day that has passed today ("5 PM" at 18:00) is asked about, never moved to
tomorrow on its own; code reads the yes too, so the model can't confirm it.

A time given alone ("change the time to 9", "21:00") keeps the draft's day; the morning
or evening choice is offered on that day.

## Chat feel (around the runtime)

Our textarea replaces the runtime's input visually and sends through it (Enter sends,
Shift+Enter adds a line). The transcript keeps the user's scroll position and shows a
**New message** pill. A typing line shows while a turn runs, with Cancel. Messages are
announced with `aria-live`. Chips and choices are buttons in a row above the input.

## Limits kept

Instructions under 5,000 characters. A Northgate turn uses at most 4 model calls.
Conformance, sign-off, consent, sample-data labels and the guided demo stay as they are.
