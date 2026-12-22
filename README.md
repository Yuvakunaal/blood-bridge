# Blood Bridge

[![CI](https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml)

Blood Bridge helps a hospital coordinator find compatible red cells across three independent blood banks. After a person signs off the request, the coordinator chooses which banks to ask and code ranks the verified replies. The coordinator can then request a hold in each selected bank’s window, and only staff approval turns pending units into an approved reservation.

> **Sample data. Not for clinical use.** This Open Agentic Web Challenge entry uses fictional hospitals, blood banks and inventory. Don’t enter real patient information.

| Live site | What to try |
| --- | --- |
| [Blood Bridge](https://blood-bridge-aqu.pages.dev/) | Start here to create a request and compare replies. |
| [Northgate Blood Centre](https://northgate-blood-centre.pages.dev/) | Review holds as staff and inspect stock by group. |
| [Riverside Blood Bank](https://riverside-blood-bank.pages.dev/) | Check the approval queue for a Riverside hold. |
| [Hillview Blood Centre](https://hillview-blood-centre.pages.dev/) | Try the optional **Break it** injection demo. |

## Try it in 2 minutes

1. **No key needed.** Open [Blood Bridge](https://blood-bridge-aqu.pages.dev/) in a fresh browser profile. Select **Try the guided demo (no key needed)** → **Draft request** → **Sign off**. Review the draft and confirm **Sign off request**.
2. Select **Ask banks**. Each consent card names one bank. Allow all three for a full comparison or decline one and inspect **Activity → Flow**. Select a bank to see what was sent, what was withheld and how long it took. Select **View comparison** to see the ranking. The scripted demo reads shared sample stock and stops before a hold.
3. **With your own key.** Exit the demo. In **AI model settings**, choose a trusted compatible provider, enter the key there and select **Save and start**. Try “4 units of O negative, needed within 3 hours”. Review, sign off and ask banks again. The result depends on the current stock.
4. **Optional staff handoff.** Choose **Reserve** on the recommendation, open the bank window and select **Confirm hold**. From **The network**, open that bank’s staff page. Match the reference before choosing **Approve** → **Approve hold**. Back at the desk, ask “Check hold status”. For a split, repeat the confirmation and decision for each bank.

Approvals change shared sample stock. If a group is low, staff can confirm **Refill sample stock**. It preserves holds and higher counts. The nightly Worker restores starting levels at 03:00 IST. Only act on your own sample requests.

## How a request travels

```mermaid
flowchart TD
    A[Coordinator reviews draft] --> B[Human sign-off]
    B --> C{Consent per bank}
    C -->|Decline| D[Skip that bank]
    C -->|Allow| E[Read bank stock]
    E --> F[Code checks compatibility and ranks replies]
    F --> G[Confirm in each chosen bank window]
    G --> H[Pending staff decision]
    H -->|Approve| I[Assign unit IDs and reduce stock]
    H -->|Reject or expire| J[Release pending units]
```

### What the coordinator sees

The desk shows real consent and timing events. This example has three verified replies.

![Activity showing the coordinator request, sign-off, bank timings and the Riverside stock message](docs/screenshots/activity.png)

The cards show stock at search time. A proposal for two units still shows zero approved.

![Three ranked O-negative stock replies with Riverside marked Best match and two units uncovered](docs/screenshots/comparison.png)

In this four-unit example, Riverside had six units when the desk searched. The coverage strip and receipt show the four units staff later approved. Pending holds appear separately and never count as approved.

![One coverage strip showing four of four units approved, ranked bank cards and the Riverside receipt](docs/screenshots/approved.png)

### What staff see

In a separate sample request, Riverside staff can approve or reject the pending hold and see which units are held.

![Riverside staff queue and stock board with two O-negative units pending](docs/screenshots/staff.png)

## Trust and limitations

The dedicated patient fields stay in tab memory. Free-text redaction can miss identifiers. Provider requests go directly from the browser to the selected provider. Saved browser profiles can retain keys. Partner messages cannot decide compatibility, rank offers or authorize staff actions.

The staff demo is public and has no sign-in. Each bank has its own D1 database, atomic stock checks and per-client write limits. Dashboard rate-limit rules are absent on these shared pages.dev hosts. Read [Security and privacy](SECURITY.md) for the limits, audit data and reporting guidance.

## Run all four sites locally

Use Node 22.24.0 and pnpm 10.12.1. The recursive clone includes the pinned official runtime.

```sh
git clone --recurse-submodules https://github.com/Yuvakunaal/blood-bridge.git
cd blood-bridge
corepack enable
pnpm install --frozen-lockfile
pnpm sites:check
pnpm local
```

The launcher builds the sites and migrates three local D1 databases. Open [the desk](http://127.0.0.1:8090/), [Northgate](http://localhost:8081/), [Riverside](http://localhost:8082/) or [Hillview](http://localhost:8083/). Stop with Ctrl+C. For a desk-only development server run `pnpm agent:build` then `pnpm dev:desk` instead.

## Build and contribute

```sh
pnpm agent:build
pnpm lint && pnpm typecheck && pnpm test && pnpm agent:check
pnpm build:prod
```

- [Bank template](apps/blood-bank/README.md) explains how to configure a new bank, validate its identity and publish its own sample stock.
- [Blood rules](packages/blood-rules) contains deterministic TypeScript compatibility and ranking. The [desk](apps/blood-bridge) and [staff app](apps/blood-bank) use React and Vite. Each bank serves a Hono API through Pages Functions.
- [Deployment record](docs/deployment.md) covers all four live Pages sites, migrations through 0006 and the deployed nightly Worker. Production builds alone do not deploy or change D1.
- [CI](.github/workflows/ci.yml) runs on pushes and pull requests. With the local sites running, Python Playwright and Chrome installed, run `python3 scripts/check-accessibility.py` and `python3 scripts/check-conversations.py` for browser checks without a provider key.

## Licence

Project code is [MIT licensed](LICENSE). The official agentic-web runtime and tools use [Apache-2.0](LICENSES/Apache-2.0.txt).
