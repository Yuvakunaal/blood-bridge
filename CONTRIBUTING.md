# Contributing

Blood Bridge is one hospital desk and three independent blood bank sites. Start with the [README](README.md) to run all four locally, [Security and privacy](SECURITY.md) for what must never leave the desk, and the [design rules](docs/design.md) before changing a screen.

## Hard rules

- **Runtime:** never edit `agentic-web/` or the copied runtime in `apps/*/public/`. Restyle it with CSS only, in `packages/ui/src/runtime-skin.css`.
- **Provider keys:** a visitor's key goes only from the browser to their AI provider. It must never reach a server, a log, a test file or Git.
- **Patient details:** the patient's name and record number live only in `apps/blood-bridge/src/desk/private.ts`. They never appear in an action result, a request or a model message.
- **Compatibility and ranking:** both are decided only by code in `packages/blood-rules`, never by a model.
- **Sample data:** all data is fictional and labelled "Sample data. Not for clinical use."
- **Generated files:** `apps/*/public/` is written by `pnpm agent:build`. Never edit it by hand.
- **Agent instructions:** keep the `bridge_desk` instructions under 5,000 characters after the replacement strings are filled in. A new line should replace an old one.

## Before each commit

Use the Node and pnpm versions in the README, then run:

```sh
pnpm agent:build
pnpm sites:check
pnpm lint
pnpm typecheck
pnpm test
pnpm agent:check
pnpm format:check
```

Check changed screens at 1440, 1024 and 390 px wide, in light and dark, with no console errors.

## Local ports

`pnpm local` builds and serves all four sites, each bank with its own local database.

| Site | Address |
| --- | --- |
| Blood Bridge | http://127.0.0.1:8090/ |
| Northgate | http://localhost:8081/ |
| Riverside | http://localhost:8082/ |
| Hillview | http://localhost:8083/ |

## Browser checks

These need Python Playwright, Chrome and the local sites running. None needs a provider key: a stand-in plays the model. Run one with `python3 scripts/<name>`.

| Script | What it checks |
| --- | --- |
| `check-accessibility.py` | Every site against axe-core |
| `check-activity.py` | The Activity drawer, its layout and its keyboard use |
| `check-ask-banks.py` | Asking all three banks: consent, declines, timeouts, a bank that is down, and the ranking |
| `check-bank-sites.py` | Each staff site, its confirmation window, and a hold decided in another tab |
| `check-conversations.py` | Scripted conversations on the desk, with the model calls each one uses |
| `check-draft-turns.py` | Drafting and sign-off with a streaming model |
| `check-guided-demo.py` | The guided demo that needs no key |
| `check-interactive.py` | Cursor, hover and keyboard focus on every control |
| `check-isolation.py` | An unrelated pending hold is never approved, at any bank |
| `check-language.py` | The English and Hinglish switch on every site |
| `check-multi-bank.py` | Each bank from request to approval, in both languages; scripted clicks save nothing |
| `check-northgate-chat.py` | Staff chat answers when the model returns nothing |
| `check-page-signoff.py` | Sign-off from the page, then asking for stock |
| `check-split-holds.py` | A request split across two banks, each deciding on its own |
| `check-staff-model.py` | Staff chat answers checked against the bank's records |
