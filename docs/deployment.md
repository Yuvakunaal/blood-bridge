# Deployment

Sample data. Not for clinical use.

## Current deployment

Main at `a7df919` is deployed to all four Pages projects. Migrations 0005 and 0006 were applied and verified on all three D1 databases. The deployed `blood-bridge-nightly` Worker has all three production bindings and schedule `30 21 * * *` UTC (03:00 IST). The application limits are active. Dashboard rate-limit rules were skipped because these pages.dev hosts have no owner-controlled zone.

| Live site | D1 binding | Database |
| --- | --- | --- |
| [Blood Bridge](https://blood-bridge-aqu.pages.dev/) | None | None |
| [Northgate](https://northgate-blood-centre.pages.dev/) | NORTHGATE_DB | northgate-blood-centre |
| [Riverside](https://riverside-blood-bank.pages.dev/) | RIVERSIDE_DB | riverside-blood-bank |
| [Hillview](https://hillview-blood-centre.pages.dev/) | HILLVIEW_DB | hillview-blood-centre |

**No migration replay or Worker reconfiguration is needed for the repository and documentation changes.** The procedures below record the original rollout for recovery or a new environment. Preserve any existing private Worker config. Check Worker logs and each bank's nightly audit entry to verify individual runs.

## Pages settings

Each site is its own Cloudflare Pages project, built from this repository.

| Setting | Northgate | Blood Bridge |
| --- | --- | --- |
| Project name | northgate-blood-centre | blood-bridge |
| Framework preset | None | None |
| Production branch | main | main |
| Root directory | `apps/blood-bank` | Leave blank (repo root) |
| Build command | `cd ../.. && pnpm install --frozen-lockfile && pnpm build:pages:northgate` | `pnpm build:pages:bridge` |
| Build output directory | `dist/northgate` | `apps/blood-bridge/dist` |
| NODE_VERSION | `22.24.0` | `22.24.0` |
| PNPM_VERSION | `10.12.1` | `10.12.1` |
| SKIP_DEPENDENCY_INSTALL | `1` | Not set |
| D1 binding | `NORTHGATE_DB` → `northgate-blood-centre` | None |

Riverside and Hillview use Northgate's settings with their own project name, `pnpm build:pages:riverside` or `pnpm build:pages:hillview`, output directory `dist/riverside` or `dist/hillview`, and the D1 binding listed above. A bank's root directory is `apps/blood-bank` because Pages deploys the `functions/` folder of a project's root directory. No AI keys belong in any project.

After a deployment, open [Blood Bridge's manifest](https://blood-bridge-aqu.pages.dev/agent-manifest.json) and [Northgate's manifest](https://northgate-blood-centre.pages.dev/agent-manifest.json). Expect JSON at those exact addresses with HTTP 200 and public CORS.

## Step 3 · Protect active split holds

Operator only. Before pushing the Pages changes, migrations 0001 through 0004 must already be applied to each bank. The staged folders now also include 0005. Record a D1 recovery bookmark per bank. Do not run the reset scripts.

Apply the same additive migration to each bank from the repository root. It preserves every existing row and can be repeated.

```sh
pnpm --dir apps/blood-bank exec wrangler d1 execute northgate-blood-centre --remote --file migrations/0005_active_children.sql
pnpm --dir apps/blood-bank exec wrangler d1 execute riverside-blood-bank --remote --file migrations/0005_active_children.sql
pnpm --dir apps/blood-bank exec wrangler d1 execute hillview-blood-centre --remote --file migrations/0005_active_children.sql
```

In each D1 console, verify both definitions against the migration. Check for pre-existing overlapping confirmations with the second query. Several active lines belonging to one root are expected.

```sql
SELECT name, sql FROM sqlite_master
WHERE name IN ('holds_active_children', 'holds_active_child_guard');

SELECT request_ref FROM holds WHERE status IN ('pending', 'approved')
GROUP BY request_ref HAVING COUNT(DISTINCT COALESCE(parent_reference, reference)) > 1;
```

If a definition differs or the second query returns rows, pause rollout and review the affected history. The migration prevents new overlaps and leaves prior decisions intact. If a bank failed to migrate, correct the error and repeat for that bank. A Pages rollback can keep the guard. If the guard itself must be removed, pause writes first, drop only trigger holds_active_child_guard and index holds_active_children, and reapply the corrected migration before resuming writes.

## Step 13 · Shared sample data

### Before pushing main

1. Complete the 0005 checks above on all three live databases. Record fresh recovery bookmarks in D1. Leave scheduled maintenance off during rollout.
2. Apply additive, repeatable 0006 from the repository root while the previous code is running. It adds accounting tables, serial tracking and guards. It preserves current rows. Existing holds have no recorded client and stay unassigned.

```sh
pnpm --dir apps/blood-bank exec wrangler d1 execute northgate-blood-centre --remote --file migrations/0006_demo.sql
pnpm --dir apps/blood-bank exec wrangler d1 execute riverside-blood-bank --remote --file migrations/0006_demo.sql
pnpm --dir apps/blood-bank exec wrangler d1 execute hillview-blood-centre --remote --file migrations/0006_demo.sql
```

3. In each D1 console check for eight rows, zero invalid ranges, one salt and three triggers. Compare the definitions with 0006, including the client and write tables. Stop on a mismatch.

```sql
SELECT count(*) AS groups_present, sum(next_free < serial + units) AS invalid FROM stock_live;
SELECT count(*) FROM client_salt WHERE id=1;
SELECT name,sql FROM sqlite_master WHERE name IN
 ('five_pending','serial_start','serial_advance','write_budget','hold_clients');
```

4. Confirm each Pages production project still binds its own D1 database and receives the default Cloudflare visitor IP header. Keep “Remove visitor IP headers” off and avoid rewriting the client IP. No new Pages binding is needed. The app uses [CF-Connecting-IP](https://developers.cloudflare.com/fundamentals/reference/http-request-headers/#cf-connecting-ip) and ignores forwarded lists. Missing addresses share a fallback bucket. A salted digest expires from accounting on subsequent writes or nightly cleanup. The four separate rolling limits are 30 attempts per hour per IP per bank for creates, approvals, rejections and edits. Five pending confirmations per IP per bank are allowed. A split at one bank counts once. Refill has a separate one-minute cooldown shared by that bank.
5. Push with `git push origin main`. Wait for four successful Pages builds. Open each staff page and /api/stock, check eight groups, then check the desk demo and a read-only bank comparison. On a low bank confirm a refill, check the version advances once and verify pending holds are unchanged. A second attempt within a minute should give a retry time.

### After Pages smoke checks · nightly Worker

In Workers & Pages and D1 verify the same account owns the three production databases. From the repository root run the following once.

```sh
cp -n apps/blood-bank/wrangler.nightly.example.json apps/blood-bank/wrangler.nightly.json
pnpm --dir apps/blood-bank exec wrangler d1 list
```

Replace the three placeholder IDs in the ignored copy with the UUIDs for the exact matching database names. Verify all three mappings before deploying. Keep the checked-in template unchanged.

```sh
pnpm --dir apps/blood-bank exec wrangler deploy --dry-run -c wrangler.nightly.json
pnpm --dir apps/blood-bank exec wrangler deploy -c wrangler.nightly.json
```

Verify the [Cron Trigger](https://developers.cloudflare.com/workers/configuration/cron-triggers/) on blood-bridge-nightly is `30 21 * * *` UTC, daily at 03:00 IST. No public route is required. After the first run check Worker logs for each bank and run the query below on each D1. Compare stock to that bank’s sites JSON, the same source used by local reset. A new approval after the job may already have reduced it.

```sql
SELECT key,value FROM meta WHERE key IN ('nightly','stock_version');
SELECT at,event FROM audit WHERE event='nightly' ORDER BY id DESC LIMIT 2;
SELECT blood_group,units,serial FROM stock_live ORDER BY position;
```

Each bank commits independently, once per schedule day. A retry skips successful banks. All groups receive fresh ranges, even above-seed groups return to seed, and only confirmation families entirely older than 24 hours are removed. If a bank fails, fix its binding or migration and redeploy. Use refill for immediate shortages and verify the next scheduled run. To stop maintenance set crons to [] in the ignored config, redeploy and verify removal. Before rolling Pages back, disable the schedule. Keep additive database objects. After a serial rolls past 9999 the old code cannot interpret higher digits, so fix forward in that case. Never run the destructive reset on live data.

### Optional dashboard protection

The current shared pages.dev hostnames have no owner-controlled zone for these rules. The application limits work there. For an additional layer use [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) on proxied zones you control. Check the zone plan permits the number of rules and hostname filters needed. A custom-domain rule leaves the original pages.dev address reachable. Plan any origin, manifest and consent changes together before moving traffic.

1. For each bank select its zone in Cloudflare, open Security rules and choose Create rule → Rate limiting rules. Follow the [dashboard instructions](https://developers.cloudflare.com/waf/rate-limiting-rules/create-zone-dashboard/).
2. Name it for the bank. Match Hostname equals its bank hostname AND URI Path starts with /api/. On a dedicated bank zone use just the path if hostname matching is unavailable.
3. Count by IP. Start at 100 requests per 10 seconds, block for 10 seconds and deploy. Repeat for the two other hosts. Check Security events and normal dashboard polling from a shared IP before tightening. These broad burst limits supplement the individual write limits.
