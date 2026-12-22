# Publish a sample blood bank

**Sample data. Not for clinical use.** This template builds an independent staff site, an agent network and a same-origin API backed by one Cloudflare D1 database. The demo has no staff authentication. Never connect it to real inventory or enter patient details.

The three published examples are [Northgate](https://northgate-blood-centre.pages.dev/), [Riverside](https://riverside-blood-bank.pages.dev/) and [Hillview](https://hillview-blood-centre.pages.dev/). Each uses the same app. This walkthrough adds a fictional fourth bank in **your own fork**. Run commands at the repository root with Node 22.24.0 and pnpm 10.12.1.

## 1. Give the bank its own identity

```sh
git submodule update --init --recursive
pnpm install --frozen-lockfile
cp sites/northgate.json sites/westgate.json
```

In the copy, keep `kind` set to `bank` and `agentName` set to `bank_desk`. Replace the fields below. Substitute your actual planned HTTPS origin for the example before publication.

| Field                            | Westgate example                      |
| -------------------------------- | ------------------------------------- |
| id                               | westgate                              |
| name / shortName                 | Westgate Blood Bank / Westgate        |
| address / travelMinutes          | 8 Market Road, Sundarpur / 25         |
| networkName                      | westgate_blood_bank                   |
| origins.local                    | http://localhost:8084                 |
| origins.prod                     | https://westgate-blood-bank.pages.dev |
| database.name / database.binding | westgate-blood-bank / WESTGATE_DB     |
| unitPrefix / holdPrefix          | WGB / WGH                             |
| logo / accent                    | waves / `#0F766E`                     |

Use a free local port and bare origins without paths or trailing slashes. The filename must match the ID. A null production origin works during local development only. Choose `gate`, `waves` or `peaks` and a six-digit hex colour. The build generates the header, favicon and touch icon.

Edit `seed.stock` with one fictional row per ABO/Rh group. Each row gives units, days to expiry and minutes since the last update. This is also the source for refill and scheduled maintenance. Changing the JSON alone won't replace existing D1 rows.

Run **`pnpm sites:check`**. It reads all site files, validates the schemas and reports conflicting files and fields. Fix every error before building. It cannot reserve a hostname or check ownership of a Cloudflare resource.

## 2. Register and build the site

1. In [package.json](package.json) add `"build:westgate": "vite build --mode westgate"` under scripts.
2. In [the Pages Function](functions/api/%5B%5Broute%5D%5D.ts) import `westgate` from `../../../../sites/westgate.json` and add it to the configuration array before `.map`. The Function selects the bank by its sole bound database. A browser parameter cannot select it.
3. In the [root package](../../package.json) append `&& pnpm --filter @bb/blood-bank build:westgate` to `build:local`. Append `&& node scripts/build-pages.mjs westgate` to `build:prod` for CI.

```sh
pnpm agent:build
pnpm agent:check
pnpm --dir apps/blood-bank build:westgate
pnpm local
```

Open http://localhost:8084/ and /api/stock there. Expect Westgate, eight groups and IDs beginning with WGB for stocked groups. Check the edit dialog and cancel it. Stop with Ctrl+C. The local launcher migrates an isolated database for each bank. Never edit generated public files, the runtime or the submodule.

## 3. Connect a coordinator

Publishing a bank does not enroll it in another operator’s desk. Agree on origins and permission to exchange sample requests first. Set the intended coordinator in [the desk config](../../sites/blood-bridge.json) before building the bridge. In your desk fork register the bank in [BANKS](../blood-bridge/src/sites.ts) and the partner map and tools in [the network template](../blood-bridge/agent/blood_bridge.hocon.tmpl). Use `@@WESTGATE_NETWORK_URL@@` and `@@WESTGATE_NAME@@`. Review the explicit three-bank prompt, scripted demo, comparison layout and call-count fixtures before supporting another partner. Keep the expanded instructions under 5,000 characters.

Rebuild both sides. Verify that declining sends no stock query, allowing returns the bank's verified figures, a hold requires confirmation in its own window, and stock falls only after staff approval. Never share provider keys between sites.

## 4. Publish from your fork

Run `node scripts/build-pages.mjs westgate`. Check the seed header and the full list of staged SQL files.

```sh
ls apps/blood-bank/.wrangler/banks/westgate/migrations
head -2 apps/blood-bank/.wrangler/banks/westgate/migrations/0002_seed.sql
```

**Owner only, on a new empty database.** Create D1 database `westgate-blood-bank`. Confirm the staged seed names `sites/westgate.json`. The source migration 0002 belongs to Northgate. Apply the six staged files once, in order. On failure stop and inspect D1 before continuing with the first unapplied file.

```sh
for file in 0001_init 0002_seed 0003_split_holds 0004_request_guard 0005_active_children 0006_demo; do
  pnpm --dir apps/blood-bank exec wrangler d1 execute westgate-blood-bank --remote --file ".wrangler/banks/westgate/migrations/$file.sql" || break
done
```

Verify eight groups in `stock_live` and the guards in the [rollout checks](../../docs/runbook-m3.md). Create a Git-connected [Pages project](https://developers.cloudflare.com/pages/configuration/monorepos/) with root `apps/blood-bank`, output `dist/westgate`, `NODE_VERSION=22.24.0`, `PNPM_VERSION=10.12.1` and `SKIP_DEPENDENCY_INSTALL=1`. Use this build command.

```sh
cd ../.. && pnpm install --frozen-lockfile && node scripts/build-pages.mjs westgate
```

[Bind D1](https://developers.cloudflare.com/pages/functions/bindings/) as `WESTGATE_DB` only, deploy and verify the published origin, /agent-manifest.json and /api/stock. Run the official partner check with the deployed network URL and your coordinator origin. Keep preview databases separate.

The existing nightly Worker covers the original three banks only. For your own sample deployment update the bank list in [nightly.ts](server/nightly.ts) and give your Worker matching bindings using [the example configuration](wrangler.nightly.example.json). Follow the [maintenance runbook](../../docs/runbook-m3.md). Never point a demo reset at operational data.
