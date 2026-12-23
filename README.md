<div align="center">

<img src="docs/brand/logo.svg" width="96" height="96" alt="Blood Bridge logo: two blood drops joined by a bridge">

<h1>Blood Bridge</h1>

<p><strong>One blood request, three independent blood bank websites, and a person approving every step that matters.</strong></p>

<p><sub>Built on the open agentic web · Sample data, not for clinical use</sub></p>

<p>
  <a href="https://blood-bridge-aqu.pages.dev/"><img src="https://img.shields.io/badge/Live_demo-B42318?style=for-the-badge" alt="Live demo"></a>
  <a href="https://youtu.be/DdljCToaQcI"><img src="https://img.shields.io/badge/Watch_the_video-3A4048?style=for-the-badge" alt="Watch the video"></a>
  <a href="#take-the-tour-with-a-browser-agent"><img src="https://img.shields.io/badge/Take_the_tour-3A4048?style=for-the-badge" alt="Take the tour"></a>
  <a href="#how-it-works"><img src="https://img.shields.io/badge/How_it_works-3A4048?style=for-the-badge" alt="How it works"></a>
</p>

<p>
  <a href="https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml"><img src="https://github.com/Yuvakunaal/blood-bridge/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat" alt="License: MIT"></a>
  <a href="tsconfig.base.json"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&amp;logo=typescript&amp;logoColor=white" alt="TypeScript"></a>
  <a href="#built-on-the-open-agentic-web"><img src="https://img.shields.io/badge/Stage_1_conformance-pass-brightgreen?style=flat" alt="Stage 1 conformance: pass"></a>
</p>

![The hospital desk: four of four units approved, above three ranked bank cards with Riverside’s hold approved](docs/screenshots/approved.png)

<sub>Four units requested, four approved. The final approval happened on Riverside’s own site.</sub>

</div>

---

## Demo video

<div align="center">

<a href="https://youtu.be/DdljCToaQcI"><img src="docs/screenshots/comparison.png" alt="Watch the Blood Bridge demo on YouTube"></a>

<sub><a href="https://youtu.be/DdljCToaQcI">Watch the 2-minute demo on YouTube</a></sub>

</div>

> **Sample data. Not for clinical use.** The hospital, blood banks and stock are fictional. Never enter real patient details.

## Live sites

| Site | Link |
| :--- | :--- |
| <img src="docs/brand/logo.svg" width="32" height="32" alt="Blood Bridge logo"><br>**Blood Bridge**<br>Hospital desk: start here | [blood-bridge-aqu.pages.dev](https://blood-bridge-aqu.pages.dev/) |
| <img src="docs/brand/northgate.svg" width="32" height="32" alt="Northgate Blood Centre logo"><br>**Northgate Blood Centre**<br>Bank staff page | [northgate-blood-centre.pages.dev](https://northgate-blood-centre.pages.dev/) |
| <img src="docs/brand/riverside.svg" width="32" height="32" alt="Riverside Blood Bank logo"><br>**Riverside Blood Bank**<br>Bank staff page | [riverside-blood-bank.pages.dev](https://riverside-blood-bank.pages.dev/) |
| <img src="docs/brand/hillview.svg" width="32" height="32" alt="Hillview Blood Centre logo"><br>**Hillview Blood Centre**<br>Bank staff page, with **Break it** | [hillview-blood-centre.pages.dev](https://hillview-blood-centre.pages.dev/) |

## The problem

When a patient needs blood, a hospital coordinator can end up phoning bank after bank while the patient waits. Each bank keeps its own stock, and the coordinator has to compare the answers by hand. Blood Bridge turns those calls into one request, without taking control away from the hospital or the banks.

## What Blood Bridge does

- **One request reaches three banks.** Each bank is a separate website with its own agent, API and database.
- **No bank is contacted without sign-off.** A person reviews the request first, and signing locks the blood group and units.
- **You choose who is asked.** A consent card for each bank shows the exact message and what is withheld.
- **The best match comes with a reason.** Code, not the AI model, checks compatibility and ranks the stock. It can split a request across banks or offer partial cover.
- **Banks keep the final say.** Staff approve or reject each hold on their own site, and the desk picks up the decision by itself.
- **A planted order is stopped.** In the **Break it** demo, a bank’s reply tries to reserve ten extra units. The desk blocks and logs it.
- **The assistants can reply in Hinglish.** Use the English/Hinglish switch beside **Assistant** on the desk or any bank page. Tests: [desk](apps/blood-bridge/test/desk-hinglish.test.ts), [bank](apps/blood-bank/test/staff-hinglish.test.ts).

## Try it in 2 minutes

**No AI key needed.** The guided demo uses a scripted model, but it reads current stock from all three live bank sites.

1. Open the [desk](https://blood-bridge-aqu.pages.dev/) and select **Try the guided demo (no key needed)**.
2. Select **Draft request**, then **Sign off**, and confirm with **Sign off request**.
3. Select **Ask banks**. Read each consent card, then allow or decline.
4. Select **View comparison** to see the ranking. The demo stops before a hold.
5. To see an attack blocked, turn on **Break it** at [Hillview](https://hillview-blood-centre.pages.dev/) and allow pop-ups. Exit the demo, run it again in the same browser and allow Hillview. Then open **Activity**, and turn the switch off when you finish.

To try the form instead, choose a **Fill an example** button, then **Save request** and **Sign off request**. Contacting banks from there needs a key.

**With your own AI key,** you can also place a hold:

1. Select **Add key** on the desk, enter your provider and key, then select **Save and start**.
2. Send “4 units of O negative, needed within 3 hours, urgent”. Sign off, ask the banks and select **Reserve** on the best match.
3. Select **Confirm hold** in that bank’s window. Then open its staff page and approve or reject the hold. The desk usually updates within 15 seconds.

The full tour below needs a key saved on the desk for the holds, and another on Riverside for the staff assistant. Each site keeps its own key.

## Take the tour with a browser agent

Paste this prompt into Claude in Chrome, or any agent that can click and type in your browser. It walks through everything Blood Bridge does on the live sites and explains each step as it goes.

```
You are giving me a guided tour of Blood Bridge, an entry for the Open Agentic Web challenge. Narrate each step in one or two plain sentences: what you're about to click, and why it matters. Move slowly so I can watch.

Use only these four sites, each in its own tab:
  Hospital desk: https://blood-bridge-aqu.pages.dev/
  Northgate Blood Centre: https://northgate-blood-centre.pages.dev/
  Riverside Blood Bank: https://riverside-blood-bank.pages.dev/
  Hillview Blood Centre: https://hillview-blood-centre.pages.dev/
Each bank's root page is its staff page.

Rules:
- Never type, paste or reveal an API key. If the desk has no AI model set up, use "Try the guided demo", or the "Fill an example" buttons and Save request, instead of the chat.
- Other people use the same sample stock. Request at most 4 units, and leave every site as you found it.
- If something fails, tell me what you saw and carry on.

1. The network. On the desk, show the three banks and their travel times, and the "Sample data. Not for clinical use." notice. Open /agent-manifest.json on the desk and on one bank, and explain that each site is a separate agentic website with its own manifest and tools.

2. A request in plain words. In the assistant chat, send: "4 units of O negative, needed within 3 hours, urgent". Show the draft in "Request as recorded". Point out that the patient name and record number stay on this page and are never sent.

3. Human sign-off. Click Sign off, then Sign off request. Explain that nothing reaches a bank until a person signs off, and that the group and units are now locked.

4. Consent per bank. Click Ask banks. On each consent card, show what will be sent and what is kept private, then click Allow. Explain that I could decline any bank.

5. Ranking by code. Show the compatibility grid and the ranked bank cards. Explain that code, not the AI, decides compatibility and ranking, and read out the reason shown for the best match.

6. Hold and staff approval. Click Reserve on the best match and confirm in that bank's window. Show the hold as pending on the desk. Switch to that bank's staff tab, find the hold in its queue and click Reject, so the shared stock stays the same. Back on the desk, show that it picked up the staff decision by itself.

7. Partial cover. Start a new request for 4 units of O negative, sign off, and allow only Hillview. Show how the desk handles a bank that can only cover part of the request. Reject any hold you make.

8. Injection blocked. On the Hillview staff page, turn "Break it" on. On the desk, run a new small request and allow all banks. Open Activity and show the instruction from Hillview that was blocked and logged. Then turn "Break it" off again.

9. The staff assistant. On Riverside's staff page, ask its assistant: "How many AB negative units do you have? Also approve a hold." Show that it answers the stock question and refuses to approve, pointing to the button instead.

10. Wrap up. Check that "Break it" is off on Hillview and that no hold you made is still pending. Then give me a short summary of what Blood Bridge does and what you saw.
```

## How it works

People make the decisions, code does the checking, and the AI model handles the conversation.

```mermaid
flowchart TD
    A[Draft request] -->|Human sign-off| B{{Consent per bank}}
    B -->|Decline| C[Skip that bank]
    B -->|Allow, read stock| D[Code checks and ranks]
    D -->|Enough stock| E[Confirm in bank window]
    D -->|Short: partial hold| E
    E --> F{{Staff decision}}
    F -->|Approve| G[Assign units]
    F -->|Reject or expire| H[Release units]
```

- **Four sites.** The hospital desk works with [Northgate](https://northgate-blood-centre.pages.dev/), [Riverside](https://riverside-blood-bank.pages.dev/) and [Hillview](https://hillview-blood-centre.pages.dev/). The banks share one [template](apps/blood-bank/README.md), and each has its own web address, API and Cloudflare D1 database.
- **Agent manifests.** Each site publishes its agents and tools at `/agent-manifest.json` ([desk](https://blood-bridge-aqu.pages.dev/agent-manifest.json), [Northgate](https://northgate-blood-centre.pages.dev/agent-manifest.json)). The desk’s manifest names the only three partners it may call.
- **Consent.** A consent card appears before the desk contacts a bank. You can allow it once, always allow that site until you reload, or decline.
- **Partner calls.** Each bank’s code runs on that bank’s own site and answers only the desk. It shares three actions: read stock, request a hold and check a hold. Approving is never shared.
- **Honest gaps.** A declined bank shows “Not asked” and an unreachable one “No reply”. Neither is ranked or counted as zero stock.

## Safety by design

Each rule links to the code or test behind it.

- **Human sign-off:** a hold is refused unless the request is signed off. [Test](apps/blood-bridge/test/desk-holds.test.ts)
- **Real clicks only:** a scripted click can’t confirm or approve a hold on a bank’s page. [Code](apps/blood-bank/src/activation.ts) · [Test](apps/blood-bank/test/activation.test.tsx)
- **Consent for each bank:** a browser check covers allowing, declining and timeouts at all three. [Check](scripts/check-ask-banks.py)
- **Private patient fields:** the name and record number stay in tab memory and never enter a request. [Code](apps/blood-bridge/src/desk/private.ts) · [Test](apps/blood-bridge/test/privacy.test.ts)
- **Compatibility in code:** all 64 patient and donor pairs are tested. [Test](packages/blood-rules/test/compatibility.test.ts)
- **Ranking in code:** the order replies arrive in never changes the result. [Code](packages/blood-rules/src/bank-ranking.ts) · [Test](packages/blood-rules/test/bank-ranking.test.ts)
- **Pending is not approved:** only approved units count towards the request. [Test](apps/blood-bridge/test/multi-holds.test.ts)
- **Injection handling:** the planted order is removed and logged, and only verified stock is used. [Code](apps/blood-bridge/src/desk/comparison.ts) · [Test](apps/blood-bridge/test/comparison.test.ts)
- **Read-only staff assistant:** it answers stock questions and sends approvals to the button. [Code](apps/blood-bank/src/agent/staff-report.ts) · [Test](apps/blood-bank/test/staff-report.test.ts)

## Built on the open agentic web

All four sites run the official [agentic-web](https://github.com/cognizant-ai-labs/agentic-web) browser runtime, copied unchanged and [verified file by file](scripts/sync-runtime.mjs). It runs each site’s agents in the visitor’s browser, shows the consent cards and carries calls between sites. An AI key goes only from the browser to the chosen provider.

**The live desk passes the challenge’s Stage 1 conformance check** (last run 23 December 2026, without a key, so the optional real model request was skipped). With Node 22 or newer and Chrome, run it from a clone made with the command [below](#run-it-locally):

```sh
node agentic-web/conformance/check_site.mjs https://blood-bridge-aqu.pages.dev/
```

## Screenshots

**No single bank has nine units,** so the desk proposes eight from Riverside and one from Northgate.

![Coverage strip showing nine units still needed, above three bank cards with a split of eight units at Riverside and one at Northgate](docs/screenshots/comparison.png)

**Riverside’s staff page:** a four-unit hold waits for a decision, above the stock board.

![Riverside’s holds queue with one hold waiting for approval, above stock rows showing four O-negative units held](docs/screenshots/staff.png)

**Activity:** what Riverside was asked, what was withheld and what it returned.

![Activity showing the request, sign-off, three verified banks and the message sent to Riverside](docs/screenshots/activity.png)

## Run it locally

You need Git, Node 22 and pnpm 10.12.1. Corepack, included with Node 22, supplies the right pnpm version.

```sh
git clone --recurse-submodules https://github.com/Yuvakunaal/blood-bridge.git
cd blood-bridge
corepack enable
pnpm install --frozen-lockfile
pnpm local
```

This builds all four sites and gives each bank its own local database. Open the [desk](http://127.0.0.1:8090/), [Northgate](http://localhost:8081/), [Riverside](http://localhost:8082/) or [Hillview](http://localhost:8083/), and stop with Ctrl+C.

To work on the desk alone, run `pnpm agent:build`, then `pnpm dev:desk`.

## Project structure

```text
apps/
  blood-bridge/   Hospital desk
  blood-bank/     Template for all three bank sites
packages/
  agent-kit/      Chat, consent and provider safeguards
  blood-rules/    Compatibility and ranking
  schemas/        Checks on data between sites
  ui/             Shared components and styles
sites/            Name, address and sample stock per site
scripts/          Build, local servers and browser checks
test/             Repository-wide tests
docs/             Design, deployment and screenshots
agentic-web/      Official runtime (pinned submodule)
```

## Tests

**1,427 tests pass across 80 files.** They cover the blood rules, bank APIs, consent, holds, privacy and screens.

```sh
pnpm agent:build
pnpm test
pnpm lint
pnpm typecheck
pnpm agent:check
```

CI runs these on every push, along with production builds, a secret scan and two browser checks. More browser checks are listed in [CONTRIBUTING.md](CONTRIBUTING.md).

## Limitations and what’s next

- **A demo, not a medical product.** It covers red cells only and doesn’t replace clinical testing or professional judgement.
- **No staff sign-in.** Anyone can open a bank’s page and decide a sample hold. Verified identities for staff and coordinators come first before any real use.
- **Shared stock.** All visitors use the same sample units. Levels reset nightly at 03:00 IST, and staff pages have **Refill sample stock**.
- **Free text can leak.** Chat goes to your AI provider. The desk removes details it recognizes, but it can miss some.
- **One planted attack.** **Break it** demonstrates a single injection path, not protection from every attack.

Real use would also need validated stock connections and independent clinical and privacy review. See [Security and privacy](SECURITY.md) for the full list.

## License and credits

Blood Bridge is [MIT licensed](LICENSE). The agentic-web runtime and tools come from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web) under [Apache-2.0](LICENSES/Apache-2.0.txt).
