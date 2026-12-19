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
   after deployment then neither shows stale stock nor expired units. The first staff
   edit or approval fixes a row to real times.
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

Each item is one commit with tests. Lint, typecheck, tests and `agent:check` pass
before each commit.

1. PLANNED  Northgate server: Hono app, Pages Function, migration, generated seed,
   local D1 scripts, `wrangler` dev dependency. Tests run the API against SQLite
   through a small D1 adapter.
2. PLANNED  Live stock: API-backed bank store, staff stock edit dialog, the bridge's
   `get_stock` reads D1, stock replies name the staff update time.
3. PLANNED  `request_hold` shared write with its window.
4. PLANNED  Staff holds panel: Approve (confirm dialog) and Reject (reason). The
   stock table refreshes at once. A BroadcastChannel tells the staff page about new holds.
5. PLANNED  `get_hold_status` shared read.
6. PLANNED  Blood Bridge reserve flow: request reference, `prepare_hold`, receipts
   observer, hold on the desk and timeline, **Check hold status** chip, new wording.
7. PLANNED  `website_record_offer` checks the last stock reply.
8. PLANNED  Model-call counts, all checks, docs.

## Local run

See the README section "Run both sites locally with the local D1" once item 1 lands.

## Cloudflare setup

Filled in by item 8.

## Known limits

- All visitors share Northgate's one D1 database, so one judge's holds and edits are
  visible to the next. Pending holds expire after 60 minutes so they do not block
  stock for long.
- Staff actions are not signed in. The persona switch stays open so judges can
  approve holds, as `docs/blood_bridge.md` section 8.13 requires.
