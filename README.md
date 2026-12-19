# Blood Bridge

A hospital desk for finding red cells fast, built as an agentic website for the
Open Agentic Web Challenge.

> **Sample data. Not for clinical use.** Every hospital, blood bank, patient and
> stock figure in this project is fictional. Blood Bridge does not replace
> crossmatching, a blood bank's own checks or clinical judgement.

| Site                   | Role                                   | Live address                                                  |
| ---------------------- | -------------------------------------- | ------------------------------------------------------------- |
| Blood Bridge           | The hospital desk (the submitted site) | https://blood-bridge.pages.dev _(not deployed yet)_           |
| Northgate Blood Centre | A partner blood bank                   | https://northgate-blood-centre.pages.dev _(not deployed yet)_ |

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
   reads the stock through Northgate's bridge, a hidden frame on Northgate's
   origin that shares only that one read with Blood Bridge.
5. Blood Bridge records the compatible offers and ranks them in code: exact
   group first, full supply, fresh stock, travel time, then expiry.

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
pnpm dev:bank             # Northgate on http://localhost:8081/ (add ?persona=staff)
```

Run the two dev commands in separate terminals. For an existing clone, use
`git submodule update --init --recursive` before the first build.

Open the desk and either press **Guided demo** (scripted, no key needed) or add
your own key in **AI model settings**. Any OpenAI-compatible provider works;
Google AI Studio with `gemini-3.5-flash-lite` is the tested default.

Checks:

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm agent:check
```

For local production checks run `pnpm build:local` then `pnpm serve:local` after stopping both dev servers.

Production builds for Cloudflare Pages: `pnpm build:pages:bridge` and
`pnpm build:pages:northgate` (see `docs/plan-m1.md`, step 9).

## Repository layout

- `apps/blood-bridge`: the hospital desk (React, Vite).
- `apps/blood-bank`: the bank site, built per bank (Northgate for now).
- `packages/blood-rules`: compatibility, request checks and ranking, pure TypeScript.
- `packages/agent-kit`: the assistant panel and the glue around the runtime.
- `packages/ui`, `packages/schemas`: design system and shared schemas.
- `sites/*.json`: each site's name, origins and sample data.
- `agentic-web/`: the challenge's reference runtime and tools, as a git submodule. Never edited.
- `docs/`: product document, challenge notes, design rules and the milestone plan.

## Licence

MIT for this project's code. The agentic-web runtime and tools are Apache-2.0;
see [LICENSE](LICENSE).
