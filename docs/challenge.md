---
title: "Open Agentic Web Challenge"
---

# 1. The challenge at a glance

| Item | Detail |
| --- | --- |
| Name | Open Agentic Web Challenge |
| Run on | Devpost, online and public |
| Sponsor and administrator | Cognizant Technology Solutions Corporation (Teaneck, New Jersey, USA) |
| Partners named in the rules | Cognizant AI Lab, Mozilla, NANDA (MIT Media Lab), Amazon Web Services, UT Austin School of Computing, AI Commons |
| Technology behind it | Cognizant AI Lab's agentic web spec and runtime, Neuro SAN, Mozilla's Otari LLM router, MIT NANDA's index and WebAgentica work |
| Themes on Devpost | Machine Learning/AI, Web, Social Good |
| Registered participants | About 7,000 when checked |
| Submission deadline | Monday 11 January 2027, 8:00 AM Pacific Time = **9:30 PM IST, Monday 11 January 2027** |
| Total prize fund | About $13,000 including Otari credits and Aston Martin F1 swag ($10,000 in cash) |
| What you submit | A live public URL of an open agentic website, a text description, a video under two minutes on YouTube, and screenshots |
| How it is judged | Stage 1 pass or fail by a script, then Stage 2 scored on four equal criteria |
| Can you enter from India? | Yes. India is not on the excluded list |

**Which source wins.** The official rules on the challenge's Devpost page are the final word. The office hour notes and the repo README help, but where they differ from the rules, the rules apply. Section 13 lists every place they differ.

# 2. What the challenge is and why it exists

## 2.1 The problem it wants to solve

Today, personal AI agents mostly live inside the platforms that built them. The challenge team argues that without open standards, the agent economy will repeat the closed ecosystems of today's internet, where a few companies control access, visibility and connections.

The **Open Agentic Web** is their answer: a web where people and organisations choose their own agents, businesses make their services discoverable to any agent, and agents work across platforms whoever built them.

## 2.2 What they want you to build

An **open agentic website**: an ordinary public website that also publishes its own team of AI agents as public files, next to its pages. A visitor chats with those agents in their own browser, using a model and key they choose. With the visitor's permission, one site's agents can call another site's agents.

The Devpost page suggests three kinds of entry:

- **Agentify a website** so it can act for its visitors.
- **Build a tool that helps agents find or trust each other**, such as a directory or an identity check.
- **Create a reusable component** for the community, such as a library that turns any web page into an agent.

The Resources tab adds example ideas: a site that books, compares or negotiates by talking to other agentic sites; a discovery agent; a trust or identity component; a reusable JavaScript library.

## 2.3 Key principles from the repo

- Agent networks are described in **JSON configuration**, not code.
- Agent networks **run in the browser**, with no special server-side code.
- **Visitors choose the model provider and key**, so the site owner does not pay for model calls.
- Visitors choose which sites they visit and which agents they talk to.
- Agent networks can **call other agent networks by URL**.
- Agent networks can call **MCP** tools. WebMCP is listed as future work.
- Everything uses normal web technology: HTML, CSS, JavaScript, JSON, HTTPS, CORS and standard browsers. Any public host works.

## 2.4 Open source

The overview page says all work must be open source, and the rules let you build on open source software if you follow its licence. You keep ownership of your project. Submitting a code repository is optional, but a public repo and shared tools count toward potential impact.

# 3. The specification

## 3.1 Which version

The challenge uses the **Minimum Viable Specification for a Worldwide Agentic Web, MVP Profile 0.3** (dated 18 November 2026, by Cognizant AI Lab). Profile 0.2 is also accepted; the two differ only in fixed links and typos. The rules say your site must conform to the spec in the repo as of the start of the submission period.

## 3.2 The three tenets

| Tenet | What it means |
| --- | --- |
| 1. Common multi-agent representation | Your agents are a "network" written in Neuro SAN's HOCON format and published as resolved JSON. It is data, not code |
| 2. Browser execution and site composition | A runtime in the visitor's browser runs the network. With the visitor's approval, it can load another site's published network and run it in the same browser |
| 3. Pluggable inference | The site sets a default model router, and may let the visitor pick their own provider and key (BYOK, bring your own key) |

## 3.3 Files a site must publish

| File | What it holds | Rule |
| --- | --- | --- |
| `agent-manifest.json` | The list of networks (each with `name`, `front_man` and `hocon`), the model router settings, the peer policy, and optional actions, theme and links | Public, readable from other sites (`Access-Control-Allow-Origin: *`) |
| Network file, usually `<name>.network.json` | The resolved agent network | Public, at the address the manifest gives, readable from other sites |
| `links.json` | Optional map from short names to partner network URLs | Public |
| Runtime files | The JavaScript that runs the network in the browser. The repo provides a reference runtime (nsDeploy) | Served by your site |
| A chat interface | Where visitors talk to the agents | On the page |
| A model settings panel | Where visitors set the provider, model and key | Optional in the rules, but expected in practice |
| `.well-known/` files and `agent-mcp.json` | Optional discovery metadata | Not needed for conformance |

Production sites must use **HTTPS**. Plain http is accepted only on your own computer.

## 3.4 Security and privacy rules in the spec

- A partner's agent instructions are **untrusted input**. They can try to manipulate your model.
- **Consent before contact.** The visitor must approve before any third-party site or MCP service is contacted. The consent card shows the destination and the nature of the request.
- **Private context stays private.** Data in `sly_data` never passes to another network unless a named field is allowed.
- **Fail closed.** If something cannot be safely checked or exceeds a limit, it does not run and is not reported as a success.
- **The runtime owns confirmation,** not the model. Irreversible actions wait for the visitor.
- **The visitor's key** goes only to the chosen model provider. Never to your server, never to a partner, never in URLs or prompts.

## 3.5 Interoperability checks in the spec

The spec says a site is interoperable when it can show: a two-agent network and manifest on a normal HTTPS host; running in a browser with the default router and, if offered, the visitor's own key; a call to at least one grounded capability (a site action or MCP tool); loading a second site's network after approval; the second site never getting the key; private context absent at the partner; and visible errors for an invalid network, a loop, an over-budget request and a denied origin. Stage 1 relaxes the two-agent and second-site items.

# 4. Building a site with the repo

## 4.1 What is in the repo

| Part | Use |
| --- | --- |
| `docs/worldwide_agentic_web_mvp_spec.md` | The specification. Marked "must read" |
| `docs/quickstart.md` | A first walk-through |
| `docs/agentic_websites.md` | The list of sites other entrants have published. You can add yours by pull request |
| `docs/providers/` | Notes on each model provider: Otari, OpenRouter, LiteLLM, Ollama and others |
| `examples/` | Before-and-after sites: a guesthouse, harbour tours and a pizza shop |
| `skills/agentify-website/` | A skill for coding agents such as Claude Code or Codex. It turns a site into an agentic site, with scripts to build, serve and check it |
| `conformance/` | The Stage 1 checker, `check_site.mjs` |

The repo changes often. Pull the latest version before you rely on anything in it.

## 4.2 The usual route

1. Build or pick a normal website.
2. Ask a coding agent to follow `skills/agentify-website/SKILL.md` on it. The skill needs Node.js 22 or newer.
3. Optionally sketch your agents first in the hosted Neuro SAN Studio.
4. Register the site's functions as **site actions**, each marked `read`, `write` or `irreversible`. The runtime turns them into `website_<name>` tools. Irreversible ones always ask the visitor.
5. Test with the skill's scripts, then with the conformance checker.

## 4.3 Connecting to other sites

- List the partner's network URL in your agent's `tools` and the partner's origin in `allowed_peers`.
- The visitor approves each partner on a consent card.
- The partner gets only the request text your agent writes. Not the chat, not the key, not private context.
- A partner can use your site's functions only if you share them in `bridge/bridge-actions.js`, and only for sites you name. Shared writes open your own site's window for the visitor to confirm.
- Partner sites can be your own. The office hour said this does not score lower.

## 4.4 Do I need a server?

No. A static site is enough. You may still run a server for bookings, sign-in, an MCP server or a small model of your own, as long as a visitor's or judge's key never reaches it.

# 5. Stage 1: the conformance check

## 5.1 What it is

Stage 1 is **pass or fail**. After submissions close, the judges run `conformance/check_site.mjs` on the exact URL you submit. The Devpost update says this is the same script, so you can run it yourself and see the same result.

```text
node conformance/check_site.mjs https://your-site.example/
```

It needs **Node.js 22 or newer** and **Chrome or Chromium**. It ends with `Result: PASS` or `Result: FAIL`, and each failure names the check and what to fix.

## 5.2 The most common reason for disqualification

A missing or unreachable `agent-manifest.json`. The check runs on the exact URL you submit. If your agents live on a sub-page, submit that sub-page.

## 5.3 What it checks

| Code | Check | In plain words |
| --- | --- | --- |
| S1, S2 | Site | The URL leads to an `agent-manifest.json` and uses https |
| M1 to M5 | Manifest | It is valid JSON, other sites can read it (CORS), it lists networks properly, it has a working model router, and it has a peer policy |
| L1 | `links.json` | If present, it is valid and readable |
| N1 to N12 | Network file | It loads over https, other sites can read it, it parses, it is data only, it has agents with instructions, the front agent exists, every tool can be found, partner URLs are https, there is a grounded capability, private context rules name their fields |
| F1 | Files | No API key in any public agent file |
| R1 | Runtime | Notes whether the reference runtime is used. Never fails a site |
| P1 | Page runs | Chrome opens your page, sends a chat message, and your page sends a model request with your agents' instructions |
| P2 | Real model | One real model request works, if a key is set for the check |
| P3 | Grounded | An agent calls a capability the page offers |
| P4 | Asks first | Every irreversible action asks the visitor, and nothing runs after "no" |
| P5 | Partner | The page asks before contacting a partner (warning only) |
| P6 | Key | The visitor's key goes only to the model router |

## 5.4 How the page check finds your chat

The check looks for the chat box, send button, key field and start button on your page. The repo's runtime marks them with `data-agent-check` attributes (`key`, `key-save`, `input`, `send`, `start`). If you build your own interface, keep those marks so the check can use your page.

## 5.5 Keys for the check

The real model request is optional. The check reads a key only from variables that start with `CONFORMANCE_`, such as `CONFORMANCE_OTARI_API_KEY`, `CONFORMANCE_GROQ_API_KEY` or `CONFORMANCE_OPENAI_API_KEY`, never your everyday variables. Without a key, it skips that one request and can still pass.

## 5.6 What Stage 1 does not check

Stage 1 does not test everything in the spec, for example how you treat a partner's instructions, failing closed, or visible errors for loops and budgets. Judges care about these in Stage 2, under security.

## 5.7 If your site is down during the check

The script retries. Only an outage of several days should keep you out of judging. Still, a site that does not answer at judging fails.

# 6. What to submit on Devpost

## 6.1 Required

| Item | Details |
| --- | --- |
| Site URL | A public URL of your open agentic website that meets the requirements. It must serve `agent-manifest.json` |
| Text description | The project's features and functionality, in English |
| Video | Under two minutes, on YouTube and public. See 6.2 |
| Screenshots | One or more screenshots of the website |
| Testing access | The site must be free and open for judges to test until judging ends. No sign-in wall |

## 6.2 Video rules

- **Under two minutes.** Judges do not have to watch past two minutes.
- Show the project **running in a web browser**. A concept video or AI-generated footage of a site is not enough.
- **You explain the project.** The overview page says the video cannot be AI-generated. Narrate it in your own voice to be safe.
- Upload to **YouTube**, set to public, and paste the link in the form.
- No third-party trademarks, copyrighted music or other material without permission.
- Slides, zoom-ins, screenshots and sped-up waiting are fine. Say when a part is sped up.
- Another language is fine with **English subtitles**, because judges work in English.
- If your agent acts in a third-party tool such as Slack or Stripe, show the result.

## 6.3 If you use Otari

- Give the email address on your Otari account, so usage can be matched to your entry.
- Describe in a sentence or two a problem you had with Otari and how it could improve.

## 6.4 Optional but valuable

- Describe and link tools or services you built and shared with the community. They count under potential impact.
- A link to your code repository.
- Add your site to the repo's list of agentic websites by pull request.

## 6.5 Other submission rules

- All materials must be in English, or come with an English translation.
- You may submit **more than one entry**, but each must be substantially different.
- Projects must be **new**, or significantly updated during the submission period, with the update explained.
- You can save drafts. After the deadline the submission form is locked, but you can keep fixing bugs and security issues on the live site, as long as judges can still follow it.
- Work funded by or contracted with the sponsor before the deadline is not eligible.

# 7. Judging

## 7.1 Stage 2 criteria

All four are **equally weighted**.

| Criterion | What judges ask |
| --- | --- |
| 1. Technological implementation | How well is it built, and how well does it use the open agentic web spec? |
| 2. Design | Is it a complete, coherent product experience, not just a technical proof of concept? |
| 3. Potential impact | Does it make a credible, specific case for solving a real problem for a real audience, and does the demo address it? Shared tools and community contributions count here |
| 4. Quality of the idea | Is it a creative, non-obvious use of an open agentic website that shows real understanding of the problem? |

**Tie-break:** the higher score on criterion 1 wins, then 2, then 3, then 4, then a judges' vote. So technological implementation matters most in a tie.

Judging may use expert panels, peer review, automated AI-driven analysis or a mix, in one or more rounds.

## 7.2 The judges

| Judge | Role |
| --- | --- |
| Babak Hodjat | Chief AI Officer, Cognizant |
| Ramesh Raskar | Professor, MIT, and founder of Project NANDA |
| Risto Miikkulainen | Professor of Computer Science, UT Austin |
| Toto Bille | Senior Engineer, Mozilla.ai |
| Madisen Taylor | Director, AI Commons |

## 7.3 What the office hour said judges value

- **Useful ideas.** A useful agentic website, not a technical demo. "Think of the creativity of the early web in the 1990s."
- **Security matters a lot,** including resistance to injected instructions, even though the spec does not cover all of it. Safe and useful beats a risky demo. Describe your security approach in the submission.
- **Unique entries earn extra.** Entries are grouped by use case. Copies of the examples, such as a coffee shop or pizza place, stand out less. A real business people can use stands out more.
- **Two-role flows are welcome.** Add a labelled persona switch so one judge can see both sides.
- **Your own partner sites are fine** and do not score lower.
- **Synthetic data is fine** if clearly labelled. A guided demo mode helps.
- **AI-written code is fine.**
- **Phone-only building is fine.** Say so, and note if the site works best on mobile.

## 7.4 How judges review an entry

They read the submission form first, then watch the video, then try the live site. They can **search entries and video transcripts by keyword**, so put clear keywords in your description. Judges using Otari can also see traces of each agent request and its cost.

# 8. Prizes

| Place | Cash | Otari credit | Other |
| --- | --- | --- | --- |
| 1st | $5,000 | $1,500 | Replica Aston Martin F1 helmet, signed cap and team pullover, social promotion |
| 2nd | $3,000 | $750 | Signed cap and team pullover, social promotion |
| 3rd | $2,000 | $500 | Signed cap, social promotion |
| Employee prize | None | $250 | Swag, social promotion. Only for employees of the sponsor and partners |

- One prize per entry. Prizes cannot be transferred.
- Winners must sign affidavits and return tax forms before payment. People outside the USA usually fill in a **W-8BEN**. Payment is made within about 60 days of the completed forms.
- Winners pay any taxes and fees in their own country. Ask a tax adviser how a foreign prize is taxed in India.
- There is no full ranking. Teams that do not win may be invited to showcase their sites.
- The office hour said the prize table lists Otari credits only for 1st place. The rules list credits for 2nd and 3rd too, so the rules apply.

# 9. Who can enter

- You must be **above the age of majority** in your country (18 in India). Younger people can ask a parent, guardian or other eligible adult to enter for them.
- **Individuals, teams and organisations** can enter. A team names one representative, who submits and receives any prize.
- You can be in more than one team and also enter alone.
- **Not eligible:** residents of Brazil, Quebec, Russia, Crimea, Cuba, Iran, North Korea and any country under full US sanctions; the judges and their teams; people involved in running the challenge and their families.
- **Employees** of Cognizant, the partners and their affiliates can enter but can win only the employee prize. The office hour said Cognizant and Otari employees cannot win cash.

# 10. Models, keys and who pays

## 10.1 Who pays for model calls

By default, **the visitor pays**, with their own key. Judges bring their own keys, so you do not pay for their use. A site may pay instead by pointing its default router at a small proxy that adds the site's own key, with spending limits.

## 10.2 Which providers work

Any **OpenAI-compatible provider that accepts calls from a browser**. The repo names OpenAI, OpenRouter, hosted Otari and self-hosted LiteLLM. The examples use hosted Otari with `alibaba/qwen3.8-flash`. Pick a model that can make tool calls. Ollama works only on your own computer.

Judges may use Otari, their own OpenAI keys or others, so accept any OpenAI-compatible endpoint. The settings panel's "Connect with Otari" and "Connect with OpenRouter" buttons let visitors sign in instead of pasting a key, on https sites or localhost.

## 10.3 Otari credits

Otari is Mozilla's open-source LLM router. Free credits were offered to early registrants, including a later round of $10 for the first 100 to claim. The office hour said **no Otari credits are left**, and the team will ask Otari about another round.

## 10.4 Key rules

The office hour said to treat model keys like credit cards:

- Keep your own keys on a server, **never in the page** or any public file.
- Set usage limits so nobody can run up your bill.
- **Send a visitor's key straight to the provider or router, never to your server. Breaking this rule disqualifies the entry.**
- You can use a small model on your own server for your own tasks, but never with a visitor's or judge's key.
- If your free allowance runs out, replying in chat to ask for the visitor's key, with a normal 200 response, is fine and does not fail Stage 1.
- Any script on your page can read a saved key. So load few or no third-party scripts, send a strict Content Security Policy, and suggest visitors use a key with a spending limit.

## 10.5 No-key demo mode

A no-key demo is allowed, but the agent must still run the agent network's instructions. Put your fallback behind the base URL listed in the manifest. Visitors must also be able to enter a key and run the network on a real model. A script that only answers questions about your site can count as the "model", as long as the interface is a chat message in and an answer out, and another site could still run your network on a real model.

# 11. Timeline

All times converted to India Standard Time (UTC+5:30). Pacific Time in winter is UTC-8.

| Event | Pacific Time | India time (IST) |
| --- | --- | --- |
| Submissions opened | Wed 11 Nov 2026, 8:00 PM | Thu 12 Nov 2026, 9:30 AM |
| Office hour (held) | Thu 17 Dec 2026, 9:00 AM | Thu 17 Dec 2026, 10:30 PM |
| Possible next office hour | First week of January 2027 | To be announced |
| **Submission deadline** | **Mon 11 Jan 2027, 8:00 AM** | **Mon 11 Jan 2027, 9:30 PM** |
| Stage 1 checks and judging start | Mon 11 Jan 2027, 10:00 AM | Mon 11 Jan 2027, 11:30 PM |
| Judging ends | Mon 18 Jan 2027, 5:00 PM | **Tue 19 Jan 2027, 6:30 AM** |
| Winners announced | On or around Tue 19 Jan 2027, 8:00 AM | Tue 19 Jan 2027, 9:30 PM |
| Public announcement | Around 20 Jan 2027, to be confirmed | Around 20 Jan 2027 |

**Keep your site live.** The office hour says from 11 January to at least 18 January. The rules say the site must stay free and open to test until judging ends, which is **6:30 AM IST on 19 January 2027**. Keep it up longer to be safe, because winners and featured entries may need it for longer.

# 12. Community and support

| Channel | Best for |
| --- | --- |
| Slack (invite on the Devpost Resources and Updates tabs) | General community chat |
| GitHub Discussions on the agentic-web repo | Technical questions, showing your site, polls, finding partners, ideas |
| GitHub Issues on the agentic-web repo | Bug reports |
| Devpost forum (Discussions tab) | Rules and judging questions |
| Mozilla's Discord, `#otari-ai` channel | Help with Otari only |

The office hour said there is no Discord for the challenge itself. The repo also has a page where you can list your site so other entrants can connect to it. After the challenge, the team may publish the runtime and interface as libraries you can import.

# 13. Where the office hour and the rules differ

| Topic | Office hour notes | Official rules | Go by |
| --- | --- | --- | --- |
| Prizes for 2nd and 3rd | Cash only | Cash plus $750 and $500 in Otari credits | Rules |
| Video narration | Voice-over tools and AI dubbing are fine | The video must include the entrant explaining the project, and the overview says it cannot be AI-generated | Rules: narrate yourself |
| How long the site stays live | 11 to at least 18 January | Free and open to test until judging ends, 5:00 PM Pacific on 18 January (6:30 AM IST on 19 January) | Rules, and longer if you can |
| Changes after submitting | Keep fixing bugs and security issues | The submission form is locked after the deadline; the project page can still be updated | Both: the form is locked, the live site can improve if judges can still follow it |
| Language | Any narration language with English subtitles | All materials in English or with an English translation | Both agree |
| Backend | Not needed | Not required, but allowed | Both agree |

# 14. Official resources

- **The challenge page on Devpost** (search "Open Agentic Web Challenge"). Its tabs: Overview, Rules, Resources, Updates, Discussions, Project gallery and My projects.
- **The agentic-web repository** on GitHub, `cognizant-ai-labs/agentic-web`: the spec, examples, skill, conformance checker and FAQ.
- **The Open Agentic Web site,** worldwideagenticweb.org, with its own FAQ.
- **Neuro SAN Studio** from Cognizant AI Lab, for designing multi-agent networks.
- **Otari** from Mozilla, an open-source LLM router.
- **NANDA Index** from MIT, a registry for AI agents.
- Background reading posted on the Updates tab: "What is the World Wide Agentic Web?" and "How AI Agents Can Negotiate and Transact on the Open Agentic Web".
- Recordings and summaries of earlier office hours (19 November, 24 November, 3 December and 17 December) on the Updates tab.

# 15. Gotchas

| Gotcha | What to do |
| --- | --- |
| Submitting a URL that does not serve `agent-manifest.json` | Submit the exact folder or page where the manifest lives, and open the manifest at that address before you submit |
| Missing `Access-Control-Allow-Origin: *` on the manifest or network file | Send it on every public agent file and on any redirect to them |
| Using http, localhost or a Codespaces address | Use a public https host. Replace every localhost partner address before deploying |
| A sign-in wall, password or paywall | Judges and the check must reach the chat and key settings with no sign-in |
| An API key in any page, script or public file | Keep keys out. The check scans for them |
| Sending a visitor's key to your own server | Never. It disqualifies the entry |
| An irreversible action that runs without asking | Mark it irreversible so the runtime asks |
| A custom chat interface the check cannot find | Keep the `data-agent-check` marks |
| A default model with no credits left | Make the settings panel easy, offer a no-key demo, and ask for a key in chat if the default fails |
| A provider that refuses browser calls (CORS) | Test each provider in Chrome and watch the console |
| `X-Frame-Options` on the `bridge/` folder | Do not send it, or partners cannot use your shared actions |
| Third-party scripts such as analytics | Avoid them on agent pages, because they can read the saved key |
| A video over two minutes or with copyrighted music | Keep it under two minutes, with your own voice and no copyrighted music |
| A generic copy of the examples | Pick a real, specific use case that is not already on the list of entered sites |
| Deadline confusion | The deadline is 9:30 PM IST on Monday 11 January 2027. Submit well before it |
| Taking the site down too early | Keep it up until at least 19 January 2027 IST, and longer if possible |
| Old repo copy | Pull the latest repo before building and before the final check |
| Partner limits | Each message allows at most 4 partner calls, 1 per partner, 24 agent calls, 90 seconds and a depth of 5 |

# 16. Final checklist before you submit

- [ ] Registered on Devpost, and eligible (adult, not in an excluded country).
- [ ] `node conformance/check_site.mjs <your URL>` ends with `Result: PASS` on the live https address.
- [ ] `agent-manifest.json` opens at the exact URL you will submit.
- [ ] The chat and key settings work with no sign-in, on at least two providers.
- [ ] No key in any public file, and visitors' keys go only to their provider.
- [ ] Every irreversible action asks first. Partners are contacted only after a consent card.
- [ ] A labelled persona switch for any two-role flow, and a no-key demo mode.
- [ ] Synthetic data labelled clearly on the site and in the description.
- [ ] Video under two minutes, public on YouTube, your own narration, real site shown, no copyrighted music.
- [ ] One or more screenshots.
- [ ] Description in English with clear keywords, the security approach, community contributions, and what each partner site does.
- [ ] Otari account email and feedback, if you used Otari.
- [ ] Partner sites listed in the manifest and explained in the description.
- [ ] The site will stay live until at least 19 January 2027 IST.
