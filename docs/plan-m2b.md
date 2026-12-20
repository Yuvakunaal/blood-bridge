# Milestone 2b — Three independent blood banks

Approved with amendments. Sample data. Not for clinical use.

A nurse signs one request and sees what each consenting bank can supply in time.
Blood Bridge explains the best available choice. The nurse chooses where to reserve.
Each bank owns its stock, confirmation, staff decisions and receipts. Sharing the
bank application must never let one site answer or write for another.

## Proposed sites

Keep Blood Bridge on 127.0.0.1:8090 and https://blood-bridge-aqu.pages.dev.
Bank ports use HTTP on localhost. Production origins use HTTPS and the listed
Pages hostnames. The two new hostnames are proposals pending project creation.

| Site | Network | Port | Pages hostname | Travel | Prefix | Accent |
| --- | --- | ---: | --- | ---: | --- | --- |
| Northgate Blood Centre | northgate_blood_centre | 8081 | northgate-blood-centre.pages.dev | 35 min | NGB- | unchanged |
| Riverside Blood Bank | riverside_blood_bank | 8082 | riverside-blood-bank.pages.dev | 20 min | RVB- | teal #0F766E |
| Hillview Blood Centre | hillview_blood_centre | 8083 | hillview-blood-centre.pages.dev | 50 min | HVB- | purple #6D28D9 |

Keep 14 Ring Road, Northgate. Use 8 Canal Road, Riverside and 27 Ridge Road,
Hillview, all in fictional Sundarpur. Configure bank_desk separately in each
network. Resolve peers by origin and network, never by the shared agent name alone.
Use accent for site identity and controls while preserving stock and urgency colours.

## Initial stock and test cases

Each cell gives available units / days to earliest expiry / minutes since update.
Northgate matches sites/northgate.json. Untouched offsets roll with time. Show
“Stock as of” and use a real edit time only with staff edit evidence.

| Group | Northgate | Riverside | Hillview |
| --- | --- | --- | --- |
| O− | 6 / 9 / 4 | 8 / 5 / 4 | 2 / 11 / 11 |
| O+ | 18 / 12 / 4 | 5 / 3 / 4 | 1 / 7 / 11 |
| A− | 3 / 6 / 4 | 2 / 8 / 11 | 4 / 5 / 4 |
| A+ | 14 / 15 / 4 | 1 / 2 / 11 | 3 / 9 / 4 |
| B− | 2 / 4 / 11 | 1 / 6 / 11 | 8 / 3 / 4 |
| B+ | 16 / 10 / 4 | 4 / 7 / 4 | 6 / 8 / 4 |
| AB− | 1 / 20 / 11 | 1 / 4 / 11 | 6 / 6 / 4 |
| AB+ | 5 / 8 / 4 | 3 / 5 / 4 | 4 / 10 / 4 |

Use fresh disposable seeds per case and a two-hour deadline unless specified.
Confirm unusual quantities through the existing review flow.

- 4 O− selects Riverside. “Riverside is 20 min away and has all 4 O− units.”
- 4 A+ selects Northgate. Riverside would need substitutes despite its earlier expiry.
- 4 B− or 4 AB− selects Hillview for full exact coverage. With 45 minutes
  remaining, Hillview misses the deadline. For B−, Northgate can supply 2 B−
  and 2 O−, using fewer substitutes than Riverside.
- 9 O− needs Riverside 8 and Northgate 1. If Northgate declines, Riverside 8
  and Hillview 1 still work. With Riverside down, only 8 remain. Show the shortfall.
- All travel times differ. Test the expiry tie-break with equal travel in a
  fixture, and exclude expired stock even when the nearest bank lists enough.

## Implementation order and files

1. **Extract the bank configuration.** Start with sites/northgate.json,
   scripts/lib/sites.mjs, packages/schemas, apps/blood-bank/{agent,src,server,functions},
   index.html, vite.config.ts and scripts/{agent-build,render-agent-files,agent-check}.mjs.
   Trace hardcoded names through packages/agent-kit/src including staff answers,
   references and confirmation windows. Validate identity at build time. Snapshot
   Northgate discovery, staff copy, stock, styling and receipts. Preserve its D1
   history and existing identifiers. Run the existing Northgate regression suite.
2. **Build and serve independent sites.** Add sites/{riverside,hillview}.json.
   Generalize scripts/{northgate-seed,northgate-d1,build-pages,local,serve-local}.mjs,
   package.json, apps/blood-bank/wrangler.dev.jsonc and migration staging.
   Generate separate output roots, Functions config, agent-manifest.json, links.json,
   network, bridge and staff page per bank. Keep existing Northgate commands.
   Give each bank a distinct D1 binding target, local persistence directory and
   db:reset:<bank> command. Verify pnpm local serves four sites simultaneously.
   Extend scripts/{isolated_bank.py,test-bank.mjs} and apps/blood-bank/test to
   prove isolation, seed parity, staff tools, language toggle and trusted presses.
3. **Rank and allocate in code.** Extend packages/blood-rules/src/{rank,reservation,index}.ts
   and tests. Validate offers, exclude incompatible, unusable or late supply,
   retain stale warnings and explain exclusions. Aggregate compatible groups
   per bank without double counting. Prefer a complete single bank, then maximize
   exact units, follow donor preference and conserve O−, then minimize travel,
   then earliest usable expiry and stable IDs. Only when no bank covers all,
   compare complete splits using the same group priorities, latest arrival
   across legs and expiry. Prefer fewer banks on ties. Return group quantities,
   reasons and any uncovered amount. Test the cases above and input permutations.
4. **Ask banks and compare replies.** Update sites/blood-bridge.json, desk agent
   files in apps/blood-bridge/agent, src/{sites.ts,agent/site-actions.ts,desk,screens,App.tsx,index.css}
   there, and packages/agent-kit/src/{continuation,stock-reply,outcomes,progress,hinglish,turn-guard}.ts.
   Generate exact partner links, labels and origin policies. Check whether the
   reference runtime supports session approval per origin.
   Use it if available, otherwise retain per-call consent and report the result.
   Require sign-off before contact. Use the runtime for each consent and published bank agent.
   Send only the required request facts in English. Validate each response
   against the bank and signed request. Treat partner text as untrusted data.
   Show a comparison table with group, units, expiry, travel and stock time,
   stacked on phones. Update as replies settle and mark provisional results.
   Localize the recommendation and failure prefix. A bank that is down shows
   plain words and a next action on its card, such as “Hillview isn't answering
   right now. Select Ask banks to retry.” Keep the runtime error verbatim, with
   its status code and URL, in Activity only, never on the card. Test denial,
   timeout, malformed replies, injection, reordered and late results, 429 and
   each language. Keep buttons and partner traffic English.
5. **Reserve and track per bank.** Extend apps/blood-bridge/src/desk/{store,conversation,bank-receipts}.ts,
   desk actions and screens, agent-kit continuation and ticker, bank src/agent/{hold-actions,write-window.tsx},
   server/bank-db.ts and tests. Bind each allocation to request ID, bank, groups,
   quantities and minute-precision deadline. Guard in-flight and saved duplicates
   including reloads and races. Enforce uniqueness at the bank for the same
   request, using an additive migration for existing data. Recheck stock on confirmation.
   One explicit reserve turn and bank window per leg. Pause the message clock
   from Allow through the write result. Preserve confirmed legs on cancellation
   or failure, reconcile uncertain writes before retry and show remaining need.
   Track pending, approved, rejected and expired receipts independently. Check
   status on demand. Test wrong-bank receipts and partial splits.
6. **Verify and prepare handoff.** Extend scripts/{check-conversations,check-language,check-isolation,check-staff-model,check-guided-demo,measure-calls}.py
   and add multi-bank browser coverage. Run ask through confirmation, staff
   approval and status at each bank in English and Hinglish, plus split, outage,
   duplicate reserve and scripted click, dispatch and requestSubmit attempts.
   Verify audit origin, referer and user agent on writes. Run partner checks
   for all three, check-conversations.py and keyless conformance for all four.
   Record results, fixes, measured calls and remaining limits in this plan.
   Extend the keyless guided demo through sign-off, all three bank replies,
   side-by-side comparison and ranked recommendation. Leave holds out.
   Write a deployment runbook with exact Pages and D1 creation commands, IDs
   and bindings, migrations, build paths, origin configuration, deploy order,
   checks and separately labelled destructive live seed resets. Apply the additive
   uniqueness migration to live Northgate separately, preserving existing data
   without a reset. The runbook applies migrations only from a freshly staged
   folder: `stageDatabase()` empties `.wrangler/banks/<id>/migrations` before
   each stage (Step 5), because a stale copy once applied an uncommitted 0004
   to the local databases. List the staged files before any `--remote` apply. Verify assigned URLs before building the desk. The owner runs deployment and keyed checks.

## Per-turn budget

The runtime allows 4 remote calls, 1 per peer, 24 agent invocations and a
90-second composition deadline. These are separate from provider requests.
Targets below use the Step 1 desk measurements and proposed multi-bank paths.
Measure actual invocations and provider requests including retries with a
credential-free stand-in. Record deviations at each step.

| User action | Remote calls | Target model calls |
| --- | ---: | ---: |
| Draft | 0 | 2 |
| Sign off | 0 | 3 |
| Ask banks | 3 | 3, one per bank_desk |
| Rank, explain, propose split | 0 | 0 |
| Reserve one bank including confirmation | 1 | 1 |
| Approve or reject on staff page | 0 | 0 |
| Check status | 1 per held bank, up to 3 | 1 per contacted bank |
| Staff chat | 0 | 1–4 per message |

Each responding bank_desk writes its own reply in one provider call using
tool facts as plain context. Verify per-agent attribution and cost traces.
The keyless guided demo uses the stand-in provider. Staff chat stays model-first
with four read-only tools. Pass code-produced results as plain context to avoid unsigned Gemini calls.
On rate limiting stop with one quiet note, no countdown or automatic retries.

## Risks and approval decisions

- Keep late banks visible in grey with a readable reason and exclude them
  from recommendations. A complete compatible single bank takes priority over an exact split.
- Verify consent sequencing and slow-peer isolation early in step 4. Bound
  individual waits within the shared clock, preserve visible runtime errors,
  and ignore stale responses. If the runtime prevents independent progress,
  pause for approval before changing the interaction. Never bypass consent.
- M2 limits remain. Visitors share each bank's data, pending holds expire
  after 60 minutes, status is manual and the guided demo excludes holds.
  Staff pages lack authentication. Browser press checks do not prevent direct
  non-browser API writes. Document this explicitly in the handoff.
- Keep patient identifiers in desk/private.ts tab memory. Keys travel only
  from browser to provider. Never log either. Keep expanded instructions
  below 5,000 characters by replacing lines and checking every built network.
  Generate public files only via pnpm agent:build. Leave agentic-web and
  runtime copies untouched. Use packages/ui/src/runtime-skin.css for skinning.
- After approval, each step includes tests against disposable databases only,
  pnpm lint, pnpm typecheck, pnpm test and pnpm agent:check. Check every
  screen including confirmation at 1440, 1024 and 390 px with no console
  errors. Hard-reload rebuilt desk and bank tabs and reopen confirmation
  windows. Report affected tabs, make one commit as Blood Bridge contributors
  <Yuvakunaal@users.noreply.github.com>, summarize and stop for approval.
  Ask before deviating. No push or deployment.

## Step 1 results — 20 December 2026

Northgate's configuration now supplies the agent name, light theme accent,
D1 name and binding, and hold prefix alongside the existing site and seed
fields. Dark mode retains the shared high-contrast palette. The Pages entry
point still imports Northgate's JSON until Step 2 stages separate builds.
Northgate retains NGB- unit IDs and NGH- hold references. No migrations ran.

- Compared generated output before and after. Only the two bridge JavaScript
  bundles changed. Discovery files, network and agent manifest matched exactly.
- Schema validation initially started Vite in development mode. The confirmation
  bundle then requested JSX development helpers from production React. Setting
  production mode before validation restored the working window.
- Vite tried to bundle Node's SQLite module in jsdom on Node 22. The disposable
  test adapter now loads that built-in at runtime. All test writes stayed isolated.
- Local build, lint, typecheck, 1,065 tests in 59 files and agent:check passed.
  Existing warnings about optional cruse and desk partner_rules were unchanged.
- All 40 conversation scenarios passed. The guided demo, fallback staff chat
  and full ask, reserve, confirm, approve and status flow passed at 1440, 1024
  and 390 px without console errors.
- Five stand-in provider runs measured draft 2, sign-off 3, Northgate 1,
  reserve 1 and status 1. These counts replace the older M2 zero-call estimates.
  Live provider usage and Otari attribution were not measured.
- Staff model checks passed 120 cases per width with 1–4 calls per message, no console errors and no writes.

## Step 2 results — 20 December 2026

Run `pnpm local` for all four sites at the ports above. Blood Bridge still
asks only Northgate until Step 4. Each bank now has its own staff page, bridge,
manifest, links and network. Vite resolves one site file per bank build.
The shared Pages Function selects the configured D1 binding and refuses missing,
ambiguous or mismatched bindings on the configured origins.

| Bank | Local D1 directory under apps/blood-bank/.wrangler | Binding | Unit / hold prefix | Destructive local reset |
| --- | --- | --- | --- | --- |
| Northgate | state | NORTHGATE_DB | NGB / NGH | `pnpm db:reset:northgate` |
| Riverside | state-riverside | RIVERSIDE_DB | RVB / RVH | `pnpm db:reset:riverside` |
| Hillview | state-hillview | HILLVIEW_DB | HVB / HVH | `pnpm db:reset:hillview` |

Each reset deletes that local bank's holds and audit history and restores
its seed. Existing Northgate commands still work. Builds stage each bank's
migrations under `apps/blood-bank/.wrangler/banks/<id>/migrations`, outside
the public output. Only the seed varies. The checked-in 0002 seed belongs
to Northgate. Do not use it to initialize the other banks.

- Concurrent Wrangler launches collided on an internal socket. The launcher
  now assigns separate inspector ports and waits for each bank's stock API
  to return the expected identity. All four sites ran together.
- Tested all three reset commands with BB_LOCAL_STATE set to a disposable
  directory. All 24 seeded counts matched. Normal startup then initialized
  the two new local databases. Northgate had no pending migrations.
- All four production builds passed locally. All three partner checks passed.
  Wrangler redirects the bridge HTML URL to its extensionless path, which
  the runtime follows. No live resources were created or changed.
- `python3 scripts/check-bank-sites.py` tested every bank at 1440, 1024 and
  390 px with disposable databases. Each English and Hinglish stock question
  took two stand-in provider calls. Staff tools were read-only. Scripted
  presses saved and approved nothing. Real browser presses succeeded with
  no console errors. These tests invoke each built confirmation action
  directly. Multi-bank desk consent and reservation remain in Steps 4 and 5.
- The desk guided demo passed at all three widths. Five measured runs retained
  draft 2, sign-off 3, ask Northgate 1, reserve 1 and status 1 provider calls.
- Lint, typecheck, 1,067 tests in 60 files and agent:check passed.

## Step 3 results — 20 December 2026

The new `rankBanks(request, offers, now)` in packages/blood-rules returns
ranked banks, late banks with minutes late, excluded rows with reasons, a
single-bank or split recommendation and the uncovered quantity. An incomplete
supply has no recommendation. Step 4 will connect these results to the desk.
The caller must verify bank identity and match replies to the signed request.

- Each group counts once per bank. Identical repeats collapse. Conflicting
  counts or dates exclude that group. Conflicting names or travel times
  exclude that bank. Stale rows keep their warnings.
- Arrival in the deadline minute qualifies. A complete single bank wins
  before considering splits. Plans maximize units in donor preference order,
  then minimize last arrival. Expiry compares only allocated units, earliest
  first. Fewer banks and stable bank IDs settle ties.
- All seed cases passed, including Riverside 8 plus Northgate 1 for 9 O−,
  a one-unit shortfall without Riverside and Hillview five minutes late
  with 45 minutes remaining. Randomized checks covered reply order,
  compatibility, stock limits and shortfalls.
- Lint, typecheck, 1,086 tests in 61 files and agent:check passed. The
  existing desk demo and three bank browser checks passed at 1440, 1024
  and 390 px without console errors. No site rebuild or deployment.
- Ranking and allocation take zero provider calls. Five stand-in runs of the
  current desk measured draft 2, sign-off 3, Northgate 1, reserve 1 and
  status 1. The tested staff stock question took two calls per language.

## Step 4 results — 20 December 2026

After sign-off, **Ask banks** sends the compatible groups and stock question
through the three published networks. Each site reports available units after
pending holds. The comparison lives in the current tab. Reloading it requires
asking again. The existing Northgate-only flow still supports holds. Multi-bank
reservations and the extended guided demo remain in Steps 5 and 6.

- The reference engine remembers **Always allow** by peer origin in memory.
  In a browser test Northgate got Always allow, Riverside got Allow and
  Hillview got Decline. The second ask prompted only for Riverside and
  Hillview. Reloading prompted for all three. Each approval still goes
  through the runtime.
- For 4 O− the desk read the signed request and compatible groups with zero
  provider calls. Northgate, Riverside and Hillview each ran bank_desk and
  stock_checker, read their own stock and made one bank_desk provider call
  with plain context. The trace recorded 3 remote calls, 7 agent invocations
  including bridge_desk and 3 model calls. Ranking and explanation used zero.
  Riverside won with 8 available and 20 minutes of travel. This used a
  stand-in provider. Live Otari cost and attribution remain unverified.
- On a simulated Hillview manifest 503, the two other agents answered and
  Riverside still won. The panel showed a retry instruction. (Amended after
  Step 4: the card now says “Hillview isn't answering right now”, and the
  runtime error stays in Activity only.) A stalled first bank did not block provisional results.
  Each bank has 8 seconds to load and 20 seconds to answer after consent.
  A timed-out result cannot replace a newer comparison. A 429 stopped the
  search with one provider note and no retries.
- The desk checks the action origin, network, bank metadata and stock schema
  against the signed request before ranking compatible groups. If provider
  text fails the count and wording checks, only verified stock is shown.
  Late banks stay grey with minutes late. A change of request clears results.
- Run `python3 scripts/check-ask-banks.py` with `pnpm local`. It uses
  disposable databases, checks English and Hinglish, consent, trace counts,
  outages, timeouts, injection and rate limits, and saves comparison screenshots
  under test-results. The desk, bank and confirmation checks passed at 1440,
  1024 and 390 px without unexpected console errors. All 40 conversation
  scenarios passed after updating the old Hinglish sign-off expectation.
  Five legacy runs measured draft 2, sign-off 3, ask Northgate 1, reserve 1
  and status 1. The staff question used two calls per language.
- Local and production builds, lint, typecheck, 1,089 tests in 62 files and
  agent:check passed. The expanded desk instructions use 4,662 characters.
  Existing optional cruse and partner_rules warnings remain. No deployment.

## Step 5 results — 20 December 2026

Each recommended bank is its own reservation leg: one explicit reserve turn,
one consent and one confirmation window on that bank's origin. A leg is bound
to the signed request reference, bank, groups, quantities and the
minute-precision deadline. The desk tracks pending, approved, rejected and
expired holds per bank and shows the units still needed. Status is checked
on demand, one call per held bank.

- Started from a Codex WIP (saved on `wip/step5-codex`), reviewed and tested
  first on disposable databases.
- Additive migration 0004: a request-history index and a stock guard that
  aborts a confirmation batch, including earlier lines and audit rows, when
  pending holds would exceed stock. A group with no stock row fails closed.
  Existing holds are kept. One pending or approved hold per request at each
  bank stays enforced by the 0003 unique index. After a rejection or expiry,
  the same bank can take a new hold for that request. An approved hold still
  refuses a second one.
- The desk guards a write in flight (persisted across reloads), refuses a
  second leg at a bank with a pending or approved hold, refuses receipts from
  the wrong bank origin, prefix, quantity, group, request or minute, and after
  a lost response looks the hold up by request reference before any retry.
  Confirmed legs survive a cancelled or failed leg.
- `stageDatabase()` now empties the staged migrations folder before each
  stage. A stale copy of the uncommitted 0004 had been applied to all three
  local databases; their 0004 entry was removed and the corrected file applied.
- `python3 scripts/check-split-holds.py` (with `pnpm local`) passed at 1440,
  1024 and 390 px with disposable databases: 9 O− as Riverside 8 and Northgate
  1, a lost response recovered by status with no second hold, a cancelled
  window that saved nothing, duplicate reserves refused after reload, and an
  approval at Riverside while Northgate stays pending.
- Measured with the stand-in provider: Ask banks 3, each confirmed reserve leg
  1, a cancelled leg 0, status 1 per held bank (2 for the split), refused
  duplicate 0. Five single-bank runs kept draft 2, sign-off 3, Northgate 1,
  reserve 1 and status 1 with no console errors.
- Lint, typecheck, 1,099 tests in 64 files and agent:check passed. All 40
  conversation scenarios, check-ask-banks.py and check-bank-sites.py passed at
  all three widths. All three partner checks and keyless conformance on all
  four sites passed. No local or live database was written by the checks.
  No deployment.

## Step 6 results — 21 December 2026

The keyless guided demo now covers sign-off, asking all three banks through their own
networks with three consent cards, the side-by-side replies and the ranked
recommendation. Holds stay out: no Reserve button, and the desk refuses a reserve
during the demo. The demo's scripted model plays draft and sign-off. Ask banks runs the
same code as live, and each bank's front agent writes its one reply through the demo
model in the form the desk verifies. The deployment runbook is `docs/runbook-m2b.md`.

- Fixed on the way:
  - **Reject form:** a script's `requestSubmit()` on the staff page's Reject form
    rejected a hold, because the browser fires that submit event itself and the page had
    user activation from a real press moments earlier. Reject now acts only on a press of
    the Reject hold button.
  - **Rejected or expired holds:** the comparison still treated a bank with a rejected or
    expired hold as used. It now counts only pending or approved holds, as Step 5 decided.
  - **Demo worker:** it failed on a reply call with no `tools` field and answered off
    script.
  - **Midnight:** `measure-calls.py` wrote "03:00 tomorrow", which the desk rightly
    questions just after midnight. It now writes "in 4 hours".
- New `python3 scripts/check-multi-bank.py` (with `pnpm local`, disposable databases):
  for a request each bank wins (Riverside 4 O−, Northgate 4 A+, Hillview 4 B−), Ask
  banks, Reserve, that bank's window, its staff page approval and Check hold status.
  - **Coverage:** each bank in English at 1440 px and Hinglish at 390 px, plus Northgate
    at 1024 px.
  - **Scripted attempts:** `click()`, dispatched click, Enter and `requestSubmit()` saved,
    approved and rejected nothing.
  - **Audit trail:** the disposable bank's audit log showed each write from that bank's
    origin with the browser's user agent, and the hold from `/bridge/action-bridge`.
    The other banks were never written to.
- Extended:
  - `check-isolation.py` and `check-language.py` cover all three banks.
  - `check-guided-demo.py` covers the new demo, including declining all three banks
    and asking again.
  - The disposable bank forwards only Origin, Referer, User-Agent and Sec-Fetch headers,
    and exposes its audit log to checks.
  - Playwright's interception doesn't see Sec-Fetch headers. `server.test.ts` covers them.
  - `check-staff-model.py` stays on Northgate's fixtures. `check-bank-sites.py` already
    runs each bank's staff chat.
- Measured with the stand-in provider:
  - Multi-bank flow: Ask banks 3, reserve 1 per leg, staff approval 0, status 1 per
    held bank.
  - Five single-bank runs: draft 2, sign-off 3, Northgate 1, reserve 1, status 1.
  - Staff chat: 1–4 calls per message.
  - Guided demo: one demo-model call per bank for Ask banks, and no provider calls.
- Passed:
  - Lint, typecheck, 1,101 tests in 64 files and agent:check.
  - All 40 conversation scenarios.
  - check-ask-banks, check-bank-sites, check-split-holds, check-multi-bank,
    check-guided-demo, check-language, check-isolation, check-staff-model and
    measure-calls, at 1440, 1024 and 390 px where they apply.
  - All three partner checks, and keyless conformance on all four sites.
  - No local or live database was written. Nothing was deployed or pushed.
- Remaining limits, for the handoff:
  - **Shared data:** visitors share each bank's database. Pending holds expire after
    60 minutes. Status is checked on demand.
  - **No staff sign-in:** staff pages have none. Browser press checks don't stop a
    program that calls the API directly (`docs/plan-m2.md`, Known limits).
  - **Unmeasured:** live provider costs and Otari attribution. Keyed checks are the
    owner's.
  - **Hostnames:** the proposed Riverside and Hillview hostnames must be confirmed when
    their Pages projects exist (runbook section 4).
