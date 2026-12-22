# Blood Bridge

[![CI](https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml)

When a patient needs blood, a hospital coordinator can end up phoning bank after bank while the patient waits. Blood Bridge lets the coordinator ask three separate blood bank sites from one desk, compare the replies side by side and request a hold that bank staff approve.

> **Sample data. Not for clinical use.** This Open Agentic Web Challenge entry uses fictional hospitals, blood banks and inventory. Don’t enter real patient information.

![The desk showing four of four units approved, three ranked bank replies and the approved Riverside hold](docs/screenshots/approved.png)

| Live site | What to try |
| --- | --- |
| [Blood Bridge](https://blood-bridge-aqu.pages.dev/) | Start here to create a request and compare replies. |
| [Northgate Blood Centre](https://northgate-blood-centre.pages.dev/) | Review holds as staff and inspect stock by group. |
| [Riverside Blood Bank](https://riverside-blood-bank.pages.dev/) | Check the approval queue for a Riverside hold. |
| [Hillview Blood Centre](https://hillview-blood-centre.pages.dev/) | Try the optional **Break it** injection demo. |
| Video | YouTube link coming soon |

## Why this is open agentic web

- **Separate sites, not one backend.** Each bank has its own web origin, `agent-manifest.json`, API and database. All three are built from one [bank template](apps/blood-bank/README.md) that can be configured for a new bank.
- **Consent for each bank.** The desk contacts a bank only after you allow it. The consent card shows the exact message to be sent and what is withheld. **Activity** keeps the record.
- **Code decides, not the model.** Compatibility and ranking are plain TypeScript in [packages/blood-rules](packages/blood-rules).
- **People approve.** The coordinator signs off before any bank is contacted and confirms each hold in the bank’s own window. Every hold then waits for a decision on the bank’s staff page.
- **Replies are data, not instructions.** Hillview’s **Break it** switch adds an instruction to reserve ten extra units. The desk blocks it, records it in **Activity** and uses only verified stock.
- **It fails closed.** A bank you decline shows “Not asked” and one that can’t be reached shows “No reply”. Neither is ranked or shown as having zero stock.

## Try it in 2 minutes

**Guided demo, no key needed**

1. Open [Blood Bridge](https://blood-bridge-aqu.pages.dev/) and select **Try the guided demo (no key needed)**.
2. Select **Draft request**, then **Sign off**, and confirm.
3. Select **Ask banks** and allow or decline each one.
4. Select **View comparison**, then open **Activity** to see what was sent. The demo stops before a hold.

**With your own key**

1. Exit the demo, open **AI model settings**, enter your provider and key, and select **Save and start**.
2. Type “4 units of O negative, needed within 3 hours”.
3. Review, sign off and ask the banks. If stock is short, the desk offers to hold what is available and shows how many units are still needed.

**Staff handoff**

1. Select **Reserve** on the recommended bank, open its window and select **Confirm hold**.
2. Open that bank’s staff page from **The network**, match the reference, then select **Approve** and **Approve hold**.
3. Return to the desk. It picks up the decision on its own, usually within 15 seconds.

Stock is shared by all visitors: staff pages have **Refill sample stock**, and starting levels return nightly at 03:00 IST.

## How a request travels

```mermaid
flowchart TD
    A[Coordinator reviews draft] --> B[Human sign-off]
    B --> C{Consent per bank}
    C -->|Decline| D[Skip that bank]
    C -->|Allow| E[Read bank stock]
    E --> F[Code checks compatibility and ranks replies]
    F -->|Enough stock| G[Confirm in each chosen bank window]
    F -->|Stock is short| K[Offer a partial hold and show units still needed]
    K --> G
    G --> H[Pending staff decision]
    H -->|Approve| I[Assign unit IDs and reduce stock]
    H -->|Reject or expire| J[Release pending units]
```

## Screenshots

**Activity:** what Riverside was asked, what was withheld and what it returned.

![Activity showing the request, sign-off, three verified banks and the message sent to Riverside](docs/screenshots/activity.png)

**Comparison:** no single bank has nine units, so the desk proposes a split across two.

![Three ranked O-negative replies with a split of eight units at Riverside and one at Northgate](docs/screenshots/comparison.png)

**Staff:** Riverside’s queue and stock board, with a four-unit hold waiting for a decision.

![Riverside staff page with one hold waiting for approval and four O-negative units held](docs/screenshots/staff.png)

## Trust and limitations

- Staff pages are public and have no sign-in, so anyone can approve a sample hold. A real deployment would need verified staff identities.
- Your key goes only from your browser to the AI provider you choose. A saved browser profile can retain it.
- The patient name and record number fields stay in the tab. Redaction of free text is heuristic and can miss identifiers.
- The project covers red cells only and doesn’t replace clinical testing or professional judgement.
- [Security and privacy](SECURITY.md) covers the full limits, audit data and how to report a concern.

## Run locally

Use Node 22.24.0 and pnpm 10.12.1. The recursive clone includes the pinned official runtime.

```sh
git clone --recurse-submodules https://github.com/Yuvakunaal/blood-bridge.git
cd blood-bridge
corepack enable
pnpm install --frozen-lockfile
pnpm sites:check
pnpm local
```

This builds all four sites and prepares three local databases. Open [the desk](http://127.0.0.1:8090/), [Northgate](http://localhost:8081/), [Riverside](http://localhost:8082/) or [Hillview](http://localhost:8083/). Stop with Ctrl+C. For the desk alone, run `pnpm agent:build` then `pnpm dev:desk`.

## Build and contribute

```sh
pnpm agent:build
pnpm lint && pnpm typecheck && pnpm test && pnpm agent:check
pnpm build:prod
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project rules and checks, and the [deployment record](docs/deployment.md) for how the live sites are set up.

## Licence

Project code is [MIT licensed](LICENSE). The official agentic-web runtime and tools use [Apache-2.0](LICENSES/Apache-2.0.txt).
