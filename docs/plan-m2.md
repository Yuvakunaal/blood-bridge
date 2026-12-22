# Blood Bridge: Milestone 2a plan and progress

> Sample data. Not for clinical use.

## Goal of Milestone 2a
Holds and staff approval, agent to agent:

1. Northgate gets a small server: Cloudflare Pages Functions (Hono) in the Northgate
   project, with a D1 database for stock and holds, on Northgate's own origin.
2. Stock is live. Northgate's staff page, its own assistant and the stock read it
   shares with Blood Bridge all read D1, so a staff edit shows up in Blood Bridge.
3. Northgate shares one write, `request_hold`, with Blood Bridge only. It opens in
   Northgate's own window, where the coordinator confirms the hold.
4. Northgate staff approve or reject pending holds. Only approval takes units out of stock.
5. Northgate shares one more read, `get_hold_status`, with Blood Bridge only.
6. Blood Bridge reserves units at the ranked bank and checks the hold, through
   Northgate's agent, only when code allows it.
7. `website_record_offer` accepts only figures that match the bank's last stock reply.
8. The Northgate turn stays at 4 model calls or fewer. All checks pass.

Out of scope for 2a: Riverside and Hillview as real sites, demo data per visitor,
staff sign-in, Cron-based expiry and reset, automatic hold polling on the desk, and
holds in the no-key guided demo.

## Key decisions

1. **Where the server lives.** Pages looks for `functions/` in a project's root
   directory. Both Pages projects build from the repository root today, so a root
   `functions/` folder would also deploy to Blood Bridge. Northgate's project root
   directory becomes `apps/blood-bank`, and its Functions live in
   `apps/blood-bank/functions/`. The build command changes to match (see "Cloudflare
   setup"). Blood Bridge's project is unchanged and gets no Functions.
2. **Names.** D1 database `northgate-blood-centre`, binding `NORTHGATE_DB`. The
   binding is set in the dashboard. No `wrangler.toml` sits in the Pages root
   directory, because Pages would then ignore the dashboard bindings. A local-only
   `apps/blood-bank/wrangler.dev.jsonc` names the same database for local migrations.
3. **API.** One Hono app in `apps/blood-bank/server/` under `/api`, served by
   `functions/api/[[route]].ts`. Only `/api/*` runs the Function. Every other path is
   a static file with the generated `_headers`. Every write checks the request is
   same-origin. No CORS header is sent. Inputs are checked with Zod and every query is
   parameterised.
4. **Seed and freshness.** `migrations/0002_seed.sql` is generated from
   `sites/northgate.json` by `scripts/northgate-seed.mjs`. A test keeps them in step.
   Seed rows keep their relative offsets (`updatedMinutesAgo`, `expiresInDays`) and are
   read relative to the time of the read, as in M1. A demo that a judge opens weeks
   after deployment then neither shows stale stock nor expired units, and nothing ranks
   as "needs rechecking" because of the seed date. The first staff edit or approval
   fixes a row to its real times. (Briefly anchored to the seed date after the live
   test; reverted.)
5. **Holds.** References look like `NGH-7K2Q9D` and come from `crypto.getRandomValues`.
   A hold is `pending`, `approved`, `rejected` or `expired`. A partial unique index
   allows one active hold per Blood Bridge request reference. Free stock is units in
   stock minus pending holds. Approval runs as one D1 batch. It approves only a
   pending hold while stock still covers it, and takes the units in the same
   transaction. Stock can never go below zero. A pending hold expires 60 minutes
   after it was placed, or when its needed-by time has passed, whichever comes first.
   Expiry is applied when holds are read, because Pages Functions have no Cron.
   Each change writes an append-only audit row with no patient data.
6. **The write window.** `apps/blood-bank/src/agent/write-window.ts` adapts the
   skill's `templates/bridge/write-window.js`. The bridge bundles it as
   `bridge/write-window.js` beside `bridge/bridge-actions.js`. The window uses the
   page's own stylesheet, read from `index.html`. It checks stock with the server
   before it shows a form, shows the hold and the free stock, and has **Confirm hold**
   and **Cancel**. It asks for no personal details. It returns only the hold
   reference and what was held.
7. **Request reference.** Blood Bridge gives each signed-off request a reference such
   as `BB-4M8XQ2` at sign-off. The hold request carries only group, units, needed-by
   and that reference.
8. **Code gates the hold.** A new desk action, `prepare_hold`, refuses unless the
   request is signed off, the code ranking puts Northgate first, the units fit the
   request and the offer, and no hold is active. It returns the exact text for
   Northgate. The turn planner sends Northgate only that text and blocks any other
   partner call. Northgate's `bank_desk` reads the text in code and calls
   `request_hold` or `get_hold_status`. Its model is not needed for this text.
9. **Facts come from receipts, not prose.** The turn guard passes every completed
   action receipt to the desk. The desk trusts a stock, hold or status receipt only
   when its action reference has Northgate's exact origin. It keeps the last stock
   reply per bank in tab memory, which item 7 uses. The hold is recorded only if it
   matches the prepared request.
10. **Wording.** "Holds aren't available yet" becomes the real next step: reserve at
    Northgate, then "Waiting for Northgate staff". Stock replies end with "Stock
    updated by Northgate staff at <time>".
11. **Instruction budget.** bridge_desk stays under 5,000 characters once the
    replacement strings are filled in. The new hold line replaces the "cannot reserve
    units yet" text.

## Data model (D1)

| Table | Columns |
| --- | --- |
| `stock` | `blood_group` (PK), `units` (0 to 999), `earliest_expiry`, `updated_at`, `first_serial`, `position`, `seed_minutes_ago`, `seed_expires_in_days`, `pinned` |
| `meta` | `key` (PK), `value`. Holds `stock_version` |
| `holds` | `reference` (PK), `request_ref`, `blood_group`, `units` (1 to 10), `needed_by`, `caller_origin`, `status`, `reason`, `unit_ids`, `created_at`, `decided_at`, `decision_id` |
| `audit` | `id`, `at`, `event`, `reference`, `detail` |

Unit IDs remain derived (`NGB-ON-4000`). Approval moves `first_serial` past the units
it releases, and the hold keeps their IDs.

## API (same origin only)

| Route | Use |
| --- | --- |
| `GET /api/stock` | Stock board with stock version, unit IDs and units held by pending holds |
| `PUT /api/stock/:group` | Staff edit of units and earliest expiry |
| `POST /api/holds/check` | Checks a hold before the window shows its form. Changes nothing |
| `POST /api/holds` | Saves a pending hold after **Confirm hold** |
| `GET /api/holds?status=pending` | Staff inbox, plus recent decisions |
| `GET /api/holds/:reference` | One hold's status |
| `POST /api/holds/:reference/approve` | Staff approval, which takes the units |
| `POST /api/holds/:reference/reject` | Staff rejection with a reason |

## Steps and status

Each item is one commit with tests. Lint, typecheck, tests and `agent:check` passed
before each commit.

1. DONE  Northgate server: Hono app (`apps/blood-bank/server`), Pages Function
   (`apps/blood-bank/functions/api/[[route]].ts`), migration, seed generated from
   `sites/northgate.json`, local D1 scripts, `pnpm local`. API tests run on SQLite
   with the real migrations.
2. DONE  Live stock: API-backed bank store, staff stock edit dialog, the bridge's
   `get_stock` reads D1, stock replies end "Stock updated by Northgate staff at <time>".
3. DONE  `request_hold` shared write and its window (`bridge/write-window.js`).
   API refusals answer HTTP 200 with `ok: false`, so browsers log no failed requests.
4. DONE  Staff holds panel: Approve (dialog with the stock change and unit IDs) and
   Reject (reason). The stock table updates at once.
5. DONE  `get_hold_status` shared read.
6. DONE  Blood Bridge reserve flow: request reference, `prepare_hold`, receipts
   observer, Hold panel, timeline stages, **Check hold status** chip, new wording.
   bridge_desk is 4,846 of 5,000 characters.
7. DONE  `website_record_offer` checks the bank's last stock reply.
8. DONE  Model-call counts, all checks, docs.

## Results (local, 20 Dec 2026)

Model calls per turn, measured on the real pages with a stand-in model
(`python3 scripts/measure-calls.py`, both sites on `pnpm local`):

| Turn | Model calls |
| --- | --- |
| Draft | 2 |
| Sign-off | 3 |
| Ask Northgate for stock (Northgate's agent included) | 1 (2 before the UI cleanup) |
| Reserve 2 units at Northgate (Northgate's agent and window included) | 1 |
| Check hold status after staff approval | 1 |

Every Northgate turn stays within 4 model calls. Code writes the hold text,
Northgate's agent reads it in code, and the desk answers from Northgate's own
receipt, so only the desk's first read needs a model.

| Check | Result |
| --- | --- |
| Lint, typecheck, `agent:check` | Pass |
| Tests | 725 pass (43 files) |
| `pnpm build:pages:bridge`, `pnpm build:pages:northgate` | Both verified, 14 required files, runtime unchanged |
| Partner check, Northgate from Blood Bridge | OK. Shares `get_stock`, `request_hold`, `get_hold_status` |
| No-key site check, Blood Bridge | PASS: 24 pass, 2 warn (S2 local HTTP, M4 demo router), 2 info (P2, P4) |
| No-key site check, Northgate | PASS: same as Blood Bridge |
| Guided demo regression | Pass at 1440, 1024 and 390 px |
| Chrome end to end | Reserve, confirm in Northgate's window, approve, check status. Also reject and not-enough-stock. No console errors. No horizontal scroll at 1440, 1024 or 390 px |
| Bridge origin rules | `request_hold` and `get_hold_status` refused from any origin but Blood Bridge's |

Not done here, by instruction: no push, no deployment, no Wrangler login. The
Cloudflare build with root directory `apps/blood-bank` is untested until the first
push. See `docs/pages.md`, "Northgate's D1 database".

## Local run

```sh
pnpm install --frozen-lockfile
pnpm local
```

Blood Bridge on http://127.0.0.1:8090/, Northgate on http://localhost:8081/
(its staff page). `pnpm northgate:db:reset` returns Northgate to the seed.

## Cloudflare setup

See `docs/pages.md`, "Northgate's D1 database": database `northgate-blood-centre`,
binding `NORTHGATE_DB`, both migrations pasted into the D1 console, and Northgate's
root directory `apps/blood-bank`.

## Known limits

- All visitors share Northgate's one D1 database, so one judge's holds and edits are
  visible to the next. Pending holds expire after 60 minutes so they do not block
  stock for long.
- The no-key guided demo does not cover holds. Its chips do not offer Reserve.
- While a hold is pending and its tab is visible, Blood Bridge reads the status every
  15 seconds and on focus, through the bank's own action bridge (get_hold_status, shared
  only with the desk's origin). No model call, message or CORS header is involved.
- Staff actions are not signed in. Northgate's staff page stays open so judges can
  approve holds, as `docs/blood_bridge.md` section 8.13 requires. This is a limit of
  the sample, not a safety design:
  - Anyone who can reach the staff page can approve or reject a hold and edit stock.
  - The API refuses writes sent by another site's page (its Origin check), but it
    accepts calls from programs outside a browser, such as curl or a script, which send
    no Origin header. Such a program can save, approve or reject a hold without anyone
    pressing Confirm hold or Approve.
  - In a browser, a hold is saved only from Confirm hold in Northgate's own window, and
    approved only from Approve and then "Approve hold" on the staff page. Each acts only
    on a person's press, a click or key press the browser delivered
    (`apps/blood-bank/src/activation.ts`): a script's `click()` or dispatched event
    writes nothing. Browser automation that drives real input, or a script calling the
    API, is outside this check.
  - Every API write is recorded in the audit log as `write_request`, with its method,
    path, result, Origin, Referer, User-Agent and Sec-Fetch headers, so a save or an
    approval can be traced to the page, window or program that sent it. Repo scripts
    that confirm or approve use a disposable in-memory database
    (`scripts/isolated_bank.py`), never the local or deployed one.
  - A real deployment would need staff sign-in, with every write checked against the
    signed-in staff member on the server. A header check alone would not do: a program
    can send any header.

## UI cleanup after the live Gemini test (20 Dec 2026)

- One role per site. Blood Bridge's header has no link to
  Northgate's staff page. Northgate always opens as its staff page at the root URL;
  old `?persona=staff` and `?persona=coordinator` links open it too. The agent-to-agent flow is unchanged: Northgate's bridge,
  the chat's link to open Northgate's window and the Confirm hold window.
- "Northgate's assistant didn't send its stock" on a first enquiry. It means no
  successful `get_stock` receipt came back. Possible causes include a missing tool call or a failed
  API read. The live trace was unavailable. Previously Northgate's `stock_checker` model could answer
  without calling the tool, even when stock was available.
  Code now calls `get_stock` for Northgate's stock agent, with one automatic retry,
  and the API client retries a failed read once. If it still fails, the desk gives
  Northgate's reason. The stock turn now takes 1 model call.
- "Stock updated by Northgate staff at <time>" was missing from the ranking reply.
  The turn guard now adds it, in code, to the final reply of any turn in which a bank's
  own `get_stock` succeeded.

## Fixes from live testing (20 Dec 2026)

Root causes, and what changed:

- **Split holds.** A hold carried one group, so 3 B− with 2 B− in stock could not be
  reserved. `allocation()` in `@bb/blood-rules` now fills the exact group first, then
  compatible groups at the ranked bank. One consent card and one Northgate window list
  every line, and staff approve each line on its own.
- **Sign-off guard.** The planner trusted the desk state read earlier in the turn. The
  turn guard now reads the live desk before any Northgate contact or reserve and
  refuses with the real state ("The current request is a draft…").
- **"Same as before".** It could carry the old needed-by time. It now copies group,
  units and urgency, and always asks for a new needed-by time, in the desk's time zone.
- **Failures.** Partner and provider failures fell back to one generic message. They
  now say rate limit, network, bad key or partner bridge, with details in Activity.
  Routine stock, reserve and status turns now take no model calls. Later changed: the
  usage counter is gone, a rate limit or quota shows one plain note under the message
  with no counts or timers, and the spec's runtime errors (denied origin, invalid
  network, cycle, over budget, loop) are shown as the runtime words them.
- **Timeline.** A persisted "New request started" marker survived reloads. A new
  request now starts an empty timeline.
- **Northgate's assistant.** One set of instructions served both Blood Bridge's agent
  over the bridge and staff on the page. The page now answers staff in code for the
  questions in `docs/northgate-chat-cases.md`. The hold actions are hidden from page
  chat, and staff reads (`list_holds`, `stock_summary`, `hold_advice`) are page-only.
  Replies never print instructions or configuration.
- **Staff chat wording.** Replies use headings and bullet lists, no em dashes, the
  page's status labels, singular "1 unit", minus signs, and staff wording.

Results, local:

| Check | Result |
| --- | --- |
| Lint, typecheck, `agent:check` | Pass. bridge_desk 4,846 and bank_desk 3,656 of 5,000 characters |
| Tests | 785 pass (47 files) |
| Partner check | OK. The bridge offers Blood Bridge only `get_stock`, `request_hold`, `get_hold_status` |
| No-key site checks, both sites | PASS: 24 pass, 2 warn (local HTTP, demo router), 2 info |
| Northgate chat cases 1–24, plus "hi", "help", "." | All pass at 1440, 1024 and 390 px, answered by code with no model call, no writes, no console errors (`python3 scripts/check-northgate-chat.py`) |
| Desk flow (`python3 scripts/measure-calls.py`) | Draft 2, sign-off 3, Northgate 0, reserve 0, status 0 model calls |
| Reuse flow in Chrome | "Same as before" asks for a time; Ask Northgate and Reserve refused on a draft, no consent card |
| Split hold in Chrome | 2 B− + 1 O−, one consent card, one window, two pending lines |
| Guided demo | Pass at 1440, 1024 and 390 px |

The grey band over the chat panel was dropped from this round: it was not a site bug.
