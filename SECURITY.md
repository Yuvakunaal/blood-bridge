# Security and privacy

**Sample data. Not for clinical use.** Anyone can open a staff page, edit fictional stock or decide a sample hold. Never put real patient details in the demo, including in chat, rejection reasons or screenshots.

## What leaves the desk

| Information | Where it goes |
| --- | --- |
| Patient name and hospital record number in the dedicated fields | The desk keeps these values [in tab memory](apps/blood-bridge/src/desk/private.ts). They are excluded from saved requests, model messages, action results and bank calls. Reloading clears them. |
| Request and hold data | The desk can restore non-identifying request state from session storage. Stock queries use the requested group and compatible stock requirements. Confirmations include a request reference, group, units and deadline. Each bank stores its own holds, decisions and unit IDs in D1. |
| Chat | The browser sends messages and relevant tool results to the provider you select. The desk strips known private field values and some labelled identifiers first. **Free-text redaction is heuristic.** An unfamiliar name or format can slip through. |
| Provider key | Enter it only in **AI model settings**. The browser calls the selected provider directly. The application never needs the key on a server, at a partner bank, in an audit log or in Git. The guided demo uses scripted responses and requires no key. |

Choose a trusted provider endpoint. The [provider boundary](packages/agent-kit/src/provider.ts) blocks same-origin authenticated fetches and redirects, and suppresses the runtime's profile cookie on local HTTP. It cannot determine whether a user-supplied external endpoint is trustworthy. Saved profiles can persist in browser local storage and the active settings in session storage. Use a private browser profile on a shared device and clear site data when finished. Extensions and scripts with access to that origin can read browser storage.

## Who can make a decision

1. A person reviews and signs the request. Sign-off locks the group and quantity. The desk checks request state before a stock search.
2. Each partner has a separate consent card. Declining skips that bank. **Always allow** remembers an origin for the running agent session. A stock enquiry gives no authority to approve a hold.
3. The [bank bridge](apps/blood-bank/src/agent/bridge-actions.ts) exposes a limited set of actions to the configured desk origin. Staff actions stay on the staff site. The desk checks returned bank identity, origin, groups, stock data and hold receipts. [Compatibility and ranking](packages/blood-rules) run in code. Model prose cannot allocate units.
4. A coordinator confirms each bank's proposal in that bank's own window. A pending hold is a request awaiting staff action. Only approved units count toward coverage. A timed-out write stays uncertain until checked. Look up its status before retrying.

Hillview's **Break it** switch demonstrates an instruction to reserve ten extra units. It synchronizes an expiring flag with the desk in the same browser profile for 15 minutes. The comparison records the blocked instruction in Activity and uses verified stock figures. The switch itself writes nothing to D1. This tests a specific injection path. Untrusted partner text and model output still need validation at every action boundary.

## What the bank enforces

The [API](apps/blood-bank/server/app.ts) rejects cross-origin browser writes and the UI checks for a user gesture on sensitive actions. These checks do not authenticate staff. A direct client can call the public demo API. Treat all sample stock and decisions as shared and changeable.

- [D1 transactions](apps/blood-bank/server/bank-db.ts) compare stock versions for edits. Confirmation checks available stock and prevents overlapping active confirmations, including split lines. Identical retries can recover the existing receipt.
- Approval rechecks pending state, the 60-minute timeout, needed-by time, expiry, stock and the current serial range. One transaction records the decision, consumes the claimed range, advances the version and audits the result. Two banks can decide independently, so a split can be partially approved.
- Each bank allows 30 attempts per rolling hour **for each** of hold creation, approval, rejection and stock editing per client IP. Up to five pending confirmations per client per bank are allowed. A shared office IP shares these limits. Changing addresses can evade them. The [limiter](apps/blood-bank/server/limits.ts) stores a bank-specific salted digest of the edge address. Missing addresses share a fallback bucket. Expired accounting entries are cleaned on later writes or nightly.
- **Refill sample stock** requires confirmation and has a one-minute cooldown per bank. It tops up groups below seed with fresh ranges and expiry, preserves higher counts and leaves holds intact. Everyone sees the result.
- The deployed [nightly Worker](apps/blood-bank/server/nightly.ts) runs at 03:00 IST across three production D1 bindings. It restores all groups to seed and deletes confirmation families only when every line is older than 24 hours. The audit history is separate. It includes stock changes and decisions plus best-effort write traces with method, path, result, reference and selected request headers. Avoid identifiers in URLs and notes.

The [deployment record](docs/deployment.md) covers migrations 0005 and 0006 and the scheduled Worker. Application limits are active. Cloudflare dashboard rate-limit rules were skipped because the shared pages.dev domains have no owner-controlled zone.

## Before any real deployment

Require verified staff and coordinator identities, role and bank authorization on every API call, authenticated partner agreements and audited overrides. Separate tenants and demo infrastructure. Replace synthetic stock and resets with validated inventory integrations and reconciliation. Establish retention and deletion policies, encryption and key management, provider agreements, monitoring, incident response and independent privacy and clinical review. This prototype covers red cells only and cannot replace clinical testing or professional decisions.

## Reporting a concern

Use GitHub's private vulnerability reporting option if available, or contact the repository owner privately. Include the affected page, expected and observed behaviour, and minimal reproduction steps using fictional data. Never attach credentials, raw browser storage, patient information or unredacted traces. Revoke an exposed provider key at its provider.
