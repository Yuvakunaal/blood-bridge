# Blood Bridge: Milestone 1 plan and progress

## Goal of Milestone 1
The smallest build that honestly passes agentic-web/conformance/check_site.mjs:
- Two agentic sites: the hospital desk (Blood Bridge) and one bank (Northgate).
- Red-cell compatibility rules in pure TypeScript, tested on all 64 pairs.
- A deterministic no-key guided demo.
- Bring your own key: any OpenAI-compatible provider, key goes only from browser to provider.
- Screens built to docs/design.md.

## Key decisions (already built)
1. The agentic-web reference runtime (runtime/ui.js mountApp) renders the chat, settings panel and consent card. React renders a stable div#agent-app with the four data-ns-slot children and boots the runtime once. We restyle it with --ns-* variables and scoped CSS only.
2. One shared store: Vite builds src/agent/site-actions.ts as a second, unhashed entry (dist/site-actions.js). The vanilla Zustand store is a shared chunk used by both the React app and site-actions.js. A Vite plugin in packages/agent-kit serves /site-actions.js in dev.
3. Northgate's bridge/bridge-actions.js is bundled on its own with esbuild before build_network.mjs runs. It shares only get_stock (read) with the Blood Bridge origin.
4. Agent files are rendered from templates (*.hocon.tmpl, agent-manifest.tmpl.json, _headers.tmpl) plus sites/*.json with --env local|prod. public/ is fully generated and gitignored. Favicons live in static/.
5. Manifests: llm_router.base_url is <origin>/demo-llm/v1 with mock: true; byok_router is https://generativelanguage.googleapis.com/v1beta/openai/; default model gemini-3.5-flash-lite. Nothing depends on Otari (its credits ran out; the Otari button is hidden).
6. Key gate: until a key is saved or the guided demo starts, the chat input is hidden and nothing is sent to /demo-llm/v1. A compact block shows "Add your AI provider key to use the assistant" with an Add key button.
7. Ranking order (packages/blood-rules/src/rank.ts): exact match, substitute order, full supply, up-to-date stock before stale (over 60 min), travel time, expiry, last updated.
8. Suggest Google AI Studio (gemini-3.5-flash-lite). The Northgate turn exceeded the tested Groq free plan’s 8,000 input tokens per minute. Visitors can override the model and URL for any OpenAI-compatible provider.
9. M1 scope cuts (moved to M2): Worker/D1/Hono backend, holds and bank approval window, Riverside and Hillview as real sites, cmdk, Recharts, Dexie, TanStack Query, Playwright. Page Content-Security-Policy is added and tested in step 9.

## Agent networks
- blood_bridge: front agent bridge_desk with website_get_desk_state, website_draft_request, website_compatible_groups, website_record_offer, website_rank_offers, the request_signoff agent, and Northgate as a partner (consent card label "Northgate Blood Centre"). request_signoff owns the irreversible website_sign_off_request (takes expectedVersion) and opens the React sign-off dialog.
- northgate_blood_centre: front agent bank_desk delegates to stock_checker, the sole owner of website_get_stock (read).

## Steps and status
1. DONE  Workspace scaffold (pnpm, strict TS 5.9, ESLint, Prettier, Vitest).
2. DONE  packages/blood-rules: compatibility, normalising, request checks, ranking, 64-pair test, fast-check.
3. DONE  packages/schemas, packages/ui (tokens, components, design-rules guard test), desk and bank stores.
4. DONE  Both React apps without AI. Plus fixes: errors only after first Save, toast spacing.
   DONE  Ranking change: fresh stock above stale, just before travel time.
5. DONE  Agent templates, render-agent-files, sync-runtime, agent-build. build_network --check OK for both.
6. DONE  Assistant panel, runtime boot, sign-off confirmation dialog. check_site PASS locally.
   DONE  UI polish pass (commit d5e1aaa): 22 items in the assistant panel, form, layout and bank.
   DONE  Manual end-to-end test with Google AI Studio (gemini-3.5-flash-lite).
7. DONE  No-key guided demo on the hospital desk. The visitor starts the worker, drafts a request, confirms sign-off, then approves Northgate. The real site actions run against a temporary in-memory desk. Both model loops run on Blood Bridge. Only the stock action crosses to the bank bridge. Exit or Save and start restores the saved desk on reload. CRUSE stays off for M1.
8. IN PROGRESS  The no-key partner and site checks passed on both local production builds. The owner will run the keyed site checks in their terminal with CONFORMANCE_GEMINI_API_KEY.
9. IN PROGRESS  Local release checks passed. No deployment yet. Follow [the Pages guide](pages.md) for the history-free first push, Git integration, both project settings and the owner-only live checks.

## Step 8 results on local production builds

| Check | Result |
| --- | --- |
| Northgate partner from Blood Bridge | PASS. All seven public resources returned HTTP 200. |
| Blood Bridge site without a key | PASS. Partner consent verified. P4 was inconclusive because the checker tried sign-off without a valid draft. |
| Northgate site without a key | PASS. Its only shared action is a read. |
| Real Gemini requests | Pending owner verification on both sites. |

Both site checks reported 24 passes, two warnings and two informational findings. S2 flags local HTTP and M4 flags the local demo router. The BYOK router passed. P2 skipped the real request and P4 concerns irreversible actions. A separate Chrome guided demo test exercised sign-off with a valid draft at 1440, 1024 and 390 px.

## Step 9 pre-deployment checks

- The public tree includes the MIT licence and Apache-2.0 notices. The pinned
  agentic-web submodule builds from a clean recursive clone. The original private
  history contains personal metadata and old local files. Publish only a fresh
  root commit as described in [the guide](pages.md).
- Node 22.24.0 and pnpm 10.12.1 passed lint, typecheck, 619 tests and agent:check.
  The bridge_desk prompt expands to 4,653 characters. The simulated Northgate
  enquiry used two model requests both before and after the bank agent split.
- Both Pages commands rendered production origins and validated all 14 required
  files per site, including discovery and bridge documents. The deployed app
  files contain no loopback addresses. The unchanged runtime contains examples
  and loopback checks and is verified byte for byte.
- Local production builds served generated CSP and CORS headers. Both no-key
  checks passed. The partner checker fetched seven public files successfully.
  Chrome exercised the two production origins with locally intercepted static
  assets, including real dialogs, Allow and Decline. Both assistant headers fit
  at 1440, 1024 and 390 px.
- No demo model server runs. Without the worker the local static server returns
  404 on GET and 405 on POST to `/demo-llm/v1`. A top-level 404 page prevents
  Pages returning the app shell for missing URLs. The checker uses the BYOK
  path. Confirm the live response and any mock-router review after deployment.

### Stage 1 comparison

The step 8 columns follow the recorded 24 passes, two warnings and two
informational findings for each site. The current columns use the full local
no-key reports. P2 skipped network calls to a real model on both occasions.

| ID | Desk step 8 | Desk now | Northgate step 8 | Northgate now |
| --- | --- | --- | --- | --- |
| S1 | PASS | PASS | PASS | PASS |
| S2 | WARN | WARN | WARN | WARN |
| M1 | PASS | PASS | PASS | PASS |
| M2 | PASS | PASS | PASS | PASS |
| M3 | PASS | PASS | PASS | PASS |
| M4 | WARN | WARN | WARN | WARN |
| M5 | PASS | PASS | PASS | PASS |
| L1 | PASS | PASS | PASS | PASS |
| N1 | PASS | PASS | PASS | PASS |
| N2 | PASS | PASS | PASS | PASS |
| N3 | PASS | PASS | PASS | PASS |
| N4 | PASS | PASS | PASS | PASS |
| N5 | PASS | PASS | PASS | PASS |
| N6 | PASS | PASS | PASS | PASS |
| N7 | PASS | PASS | PASS | PASS |
| N8 | PASS | PASS | PASS | PASS |
| N9 | PASS | PASS | PASS | PASS |
| N10 | PASS | PASS | PASS | PASS |
| N11 | PASS | PASS | PASS | PASS |
| N12 | PASS | PASS | PASS | PASS |
| F1 | PASS | PASS | PASS | PASS |
| R1 | PASS | PASS | PASS | PASS |
| P1 | PASS | PASS | PASS | PASS |
| P2 | INFO | INFO | INFO | INFO |
| P3 | PASS | PASS | PASS | PASS |
| P4 | INFO | INFO | INFO | INFO |
| P5 | PASS | PASS | PASS | PASS |
| P6 | PASS | PASS | PASS | PASS |

P4 remains inconclusive on the desk because the site conformance
script supplies no valid draft. Keep doctor confirmation after validation.
Northgate has no irreversible agent action. For P5 the desk previously showed
a consent card to the site checker. The empty desk now withholds the partner
tool until sign-off and an explicit stock enquiry, so the checker reports
“No partner”. Its PASS has less coverage. Run `python3 scripts/check-draft-turns.py`
to prove a saved draft reaches sign-off and then consent, and that cancelling
sign-off or declining contact sends nothing to Northgate. Northgate itself has
no outbound partner.

### Remaining for step 9

1. Publish the reviewed tree without the original private history. Connect
   both projects through Pages Git integration and verify both assigned URLs.
2. Check both manifests and network files, CORS, page and worker CSP, bridge
   framing, console, key isolation and consent on the live sites. Run the live
   partner check and both no-key checks, then the owner-only real-model checks.
3. Record the live evidence and replace the README deployment placeholders
   only after those checks pass.

## Local check commands (repo root)

Stop the two Vite dev servers first. The local build uses production bundles with loopback origins. The server reads both generated `_headers` files at startup. Restart it after rebuilding.

```sh
pnpm install
pnpm build:local
pnpm agent:check
pnpm serve:local
```

Run the following in a second terminal with no conformance keys set.

```sh
node agentic-web/skills/agentify-website/scripts/check_partner.mjs http://localhost:8081/northgate_blood_centre --origin http://127.0.0.1:8090
node agentic-web/conformance/check_site.mjs http://127.0.0.1:8090/ --local-site
node agentic-web/conformance/check_site.mjs http://localhost:8081/ --local-site
```

### Owner-only keyed check (zsh)

Both pages selected `gemini-3.5-flash-lite` at `https://generativelanguage.googleapis.com/v1beta/openai/` during the no-key run. The checker chooses the key from the destination. Its separate key probe uses `models/gemini-3.8-flash` in `agentic-web/conformance/key_vault.mjs`. There is no CLI model override. The partner check reads public files only.

```zsh
(
  set +x
  printf 'Google AI Studio key (hidden): '
  read -s GOOGLE_KEY </dev/tty || exit 1
  printf '\n'
  [[ -n "$GOOGLE_KEY" ]] || exit 1
  CONFORMANCE_GEMINI_API_KEY="$GOOGLE_KEY" node agentic-web/conformance/check_site.mjs http://127.0.0.1:8090/ --local-site
  CONFORMANCE_GEMINI_API_KEY="$GOOGLE_KEY" node agentic-web/conformance/check_site.mjs http://localhost:8081/ --local-site
  unset GOOGLE_KEY
)
```

## Guided demo regression
After `pnpm agent:build`, run both dev servers. With Chrome and Python Playwright available, run `python3 scripts/check-guided-demo.py`. The test uses a fresh browser and a stand-in provider. No real key is needed. It checks all three widths, off-script input, cancellations, retry, stock and ranking, cleanup and switching to a provider. The 90-second bound measures automated interactions.

## Known limits
- The runtime's loading spinner can't be changed with CSS.
- Provider discovery may probe the selected provider for agent-manifest.json.

## CSP check before Step 9
With a page policy that disallows dynamic code generation, Chrome attributed an
eval violation on both sites to Zod's Function constructor probe. The production
bundles reproduced it. Browser schema validation now runs with jitless enabled.
Retesting the development and production builds under the same policy produced
no page violations. Keep unsafe-eval disabled. The separate sandbox worker
intentionally tests that its own policy blocks code generation when it runs.
Check the actual Pages headers and browser console again after deployment.
