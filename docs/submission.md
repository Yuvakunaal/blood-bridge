# Blood Bridge

Blood Bridge helps a hospital find compatible red cells across separate blood bank sites, with matches checked by code and holds approved by people.

## The problem

A coordinator needs four units within three hours. One bank has two. A second bank’s figures are old. A public appeal could expose a patient’s identity. How can the coordinator compare options quickly and know which units are actually reserved?

## How it works

One hospital desk works with three separate agentic bank sites. A person reviews and signs the request, then chooses which banks to contact. The desk checks each reply and ranks compatible offers in code using group, quantity, freshness, travel time and expiry.

If no single bank can cover the request, the desk can propose a split. If stock is short overall, it offers to hold what is available and shows how many units are still needed. The coordinator confirms each hold in the bank’s own window. Every hold then waits for a decision on the bank’s staff page, and only approved units count toward the request.

## Privacy and security

The dedicated patient fields stay in tab memory. Provider keys go directly from the browser to the chosen AI provider. Sign-off locks the group and quantity. Hillview’s injection demo shows what happens when a reply tries to order ten extra units. Activity records the blocked instruction, and only verified stock counts.

## What we built

We used React, TypeScript, Vite and the official agentic web runtime on Cloudflare Pages. Each bank has its own Hono API and D1 database. Vitest and Playwright cover competing approvals, consent, malformed replies and keyboard access.

The [open bank template](https://github.com/Yuvakunaal/blood-bridge/tree/main/apps/blood-bank) lets another team publish a sample bank with its own identity and inventory. The coordinator gets one comparison while each bank keeps control of its stock.

**Sample data. Not for clinical use.** Red cells only. Staff pages are public, inventory is shared and free-text redaction can miss identifiers. Use fictional details only.

## Test it in 3 minutes

1. Open [Blood Bridge](https://blood-bridge-aqu.pages.dev/) in a fresh browser profile. Try the guided demo without a key. Draft, sign off, allow the banks and view the comparison. No hold is placed.
2. Exit the demo. Add your own key in **AI model settings** and enter “4 units of O negative, needed within 3 hours”. Review, sign off and select **Ask banks**. If stock is short, the desk offers a partial hold and shows how many units are still needed.
3. Select **Reserve** on the recommended bank, open its window and select **Confirm hold**. Open that bank’s staff page from **The network**, match the reference, then select **Approve** and **Approve hold**. Return to the desk. It picks up the decision on its own, usually within 15 seconds.
4. In [Hillview](https://hillview-blood-centre.pages.dev/), turn on **Break it**. In the same browser, start a fresh request, sign off and ask banks again. Allow Hillview and open **Activity** to see the blocked instruction. Turn the switch off when done.

[Blood Bridge](https://blood-bridge-aqu.pages.dev/) · [Northgate](https://northgate-blood-centre.pages.dev/) · [Riverside](https://riverside-blood-bank.pages.dev/) · [Hillview](https://hillview-blood-centre.pages.dev/)
