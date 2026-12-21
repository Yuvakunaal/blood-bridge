# Blood Bridge

[![CI](https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml)

A hospital desk for finding red cells fast, built as an agentic website for the
Open Agentic Web Challenge.

> **Sample data. Not for clinical use.** Every hospital, blood bank, patient and
> stock figure in this project is fictional. Blood Bridge does not replace
> crossmatching, a blood bank's own checks or clinical judgement.

| Site                   | Role                                   | Live address                             |
| ---------------------- | -------------------------------------- | ---------------------------------------- |
| Blood Bridge           | The hospital desk (the submitted site) | https://blood-bridge-aqu.pages.dev       |
| Northgate Blood Centre | A partner blood bank                   | https://northgate-blood-centre.pages.dev |

## What it does

A transfusion coordinator tells the desk what is needed, in their own words:
"2 units O neg by 9 PM, urgent". The desk turns that into a structured request,
asks one short question when something is missing or unusual, has a doctor sign
it off, asks a partner bank for compatible stock, and ranks the offers.

The AI model only understands words and explains. Code decides everything that
matters: blood group compatibility, the request checks and the ranking live in
`packages/blood-rules` and are tested on all 64 donor–recipient pairs.

## The agent-to-agent flow

1. The coordinator types a request. Blood Bridge's agent (`bridge_desk`) drafts
   it through the page's own actions. The page checks every value.
2. Sign-off is a separate agent (`request_signoff`). The browser opens a dialog
   for the doctor, and nothing is locked until they confirm.
3. Only for a signed-off request, Blood Bridge's agent asks Northgate. The
   browser first shows a **consent card** with the exact text that will be sent,
   such as `Red cells O-: units, earliest expiry, last update?`. Patient name and
   record number are never sent; they stay in the tab's memory.
4. After **Allow**, the browser loads Northgate's published agent network from
   Northgate's own origin and runs it locally. Northgate's front agent
   (`bank_desk`) hands the question to its stock agent (`stock_checker`), which
   calls `get_stock` through Northgate's bridge in code. A failed stock read
   gets one retry. The API client also retries network and server errors once.
   Hold writes are never retried automatically.
5. Blood Bridge records the compatible offers and ranks them in code: exact
   group first, full supply, fresh stock, travel time, then expiry. An offer is
   recorded only if it matches Northgate's own stock reply. Code adds
   “Stock updated by Northgate staff at <time>” from the stock data.
6. To reserve, the coordinator says "reserve 2 units at Northgate". Code allows
   it only for a signed-off request whose ranked offer is Northgate's, and writes
   the exact text Northgate gets: group, units, needed-by and the request
   reference, never patient details. After a second consent card, Northgate's
   agent calls `request_hold`, a write Northgate shares only with Blood Bridge.
   It opens in **Northgate's own window**, where the coordinator checks the hold
   and presses **Confirm hold**. The chat gets only the hold reference.
7. Northgate staff approve or reject the hold on Northgate's staff page. Only
   approval takes units out of stock. **Check hold status** asks Northgate's
   agent again (`get_hold_status`).

Northgate keeps its stock and holds in its own Cloudflare D1 database behind a
small API on its own origin (Pages Functions with Hono). The API never receives a
model key, chat text or patient details.

Model calls go from the visitor's browser straight to the AI provider they
chose, with their own key. The key never reaches either site, a log or git.
Northgate's agent runs on the caller's model and never sees the key.

## Run it locally

Needs Node 22 and pnpm 10.12.1 (`corepack enable` picks the pinned version).

```sh
git clone --recurse-submodules https://github.com/YOUR-ACCOUNT/blood-bridge.git
cd blood-bridge
pnpm install --frozen-lockfile
pnpm agent:build          # renders the agent files and copies the runtime
pnpm dev:desk             # Blood Bridge on http://127.0.0.1:8090/
pnpm dev:bank:api         # Northgate's API and local D1 database on :8788
pnpm dev:bank             # Northgate on http://localhost:8081/ (its staff page)
```

Run the three dev commands in separate terminals. For an existing clone, use
`git submodule update --init --recursive` before the first build.

Open the desk and either press **Guided demo** (scripted, no key needed) or add
your own key in **AI model settings**. Any OpenAI-compatible provider works;
Google AI Studio with `gemini-3.5-flash-lite` is the tested default.

Checks:

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm agent:check
```

### Run both sites locally with the local D1

One command builds both sites for local origins, applies Northgate's D1
migrations to a local database (no Cloudflare account) and serves them as Pages
would, Functions and `_headers` included:

```sh
pnpm local                 # add --no-build to serve the last build
```

- Blood Bridge: http://127.0.0.1:8090/
- Northgate: http://localhost:8081/ (always its staff page)

`pnpm northgate:db:reset` clears holds and puts the seed stock back, also while
`pnpm local` runs. Stop any dev servers on 8090 and 8081 first.

Production builds for Cloudflare Pages: `pnpm build:pages:bridge` and
`pnpm build:pages:northgate`. Northgate also needs its D1 database: see
`docs/pages.md`, "Northgate's D1 database".

## Repository layout

- `apps/blood-bridge`: the hospital desk (React, Vite).
- `apps/blood-bank`: the bank site, built per bank (Northgate for now), with its
  API in `server/` and `functions/` and its D1 migrations in `migrations/`.
- `packages/blood-rules`: compatibility, request checks and ranking, pure TypeScript.
- `packages/agent-kit`: the assistant panel and the glue around the runtime.
- `packages/ui`, `packages/schemas`: design system and shared schemas.
- `sites/*.json`: each site's name, origins and sample data.
- `agentic-web/`: the challenge's reference runtime and tools, as a git submodule. Never edited.
- `docs/`: product document, challenge notes, design rules and the milestone plan.

## Licence

MIT for this project's code. The agentic-web runtime and tools are Apache-2.0;
see [LICENSE](LICENSE).
