# Blood Bridge M1 deployment

> Sample data. Not for clinical use.

Use one GitHub repository and two Cloudflare Pages projects. Both build from
the repository root and use the production branch `main`. The URLs below are
the intended addresses. Verify that Pages assigns both names before sharing them.

## First public push from a private development repository

Use this **once**, only from the original private repository. Its older commits
include personal metadata and discarded files. Keep that history private. The
commands create a parentless commit from the tracked tree, including the public
agentic-web submodule pin. They leave the private branch and its files alone.
Only the new commit goes to the empty remote. Use a fresh clone of that public
repository for future development. Never merge or push the old private branch.

1. In GitHub select **New repository**, choose **Public**, name it `blood-bridge`
   and leave the README, licence and ignore-file options blank.
2. Set the account below to the GitHub owner. In the original repo root, review
   `git status --short` and the files in `git ls-tree -r --name-only HEAD`.
   Use GitHub's existing SSH authentication.
3. Run this in zsh after reviewing the tree.

```zsh
(
  set -e
  owner=YOUR-ACCOUNT
  [[ -z "$(git status --porcelain)" ]] || exit 1
  export GIT_AUTHOR_NAME="Blood Bridge contributors"
  export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME"
  export GIT_AUTHOR_EMAIL="$owner@users.noreply.github.com"
  export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
  snapshot=$(git commit-tree 'HEAD^{tree}' -m "Blood Bridge milestone 1")
  [[ "$(git rev-list --count "$snapshot")" = 1 ]] || exit 1
  git show --no-patch --format=fuller "$snapshot"
  git push --no-follow-tags "git@github.com:$owner/blood-bridge.git" "$snapshot:refs/heads/main"
)
```

Clone the new public repository into a separate folder with
`git clone --recurse-submodules git@github.com:YOUR-ACCOUNT/blood-bridge.git blood-bridge-public`.
Set a private GitHub noreply email for later commits. The build expects the
pinned submodule to be present.

## Pages settings

| Setting | Northgate | Blood Bridge |
| --- | --- | --- |
| Project name | northgate-blood-centre | blood-bridge |
| Framework preset | None | None |
| Production branch | main | main |
| Root directory | Leave blank (repo root) | Leave blank (repo root) |
| Build command | `pnpm build:pages:northgate` | `pnpm build:pages:bridge` |
| Build output directory | `apps/blood-bank/dist/northgate` | `apps/blood-bridge/dist` |
| NODE_VERSION | `22.24.0` | `22.24.0` |
| PNPM_VERSION | `10.12.1` | `10.12.1` |

1. Open **Workers & Pages** in the Cloudflare dashboard. Click **Create
   application**. At the bottom select **Get started** or **Continue to Pages**.
2. Choose **Import an existing Git repository** and **GitHub**. Authorize the
   Cloudflare GitHub app for the single repository. Pick the owner and
   `blood-bridge`, then **Begin setup**.
3. Start with Northgate. Enter its exact project name, branch, preset, command
   and output directory. Leave **Root directory** empty. Under **Environment
   variables** add the two version variables above. Keep automatic dependency
   installation on. Both sites use the v3 build image. No AI keys belong here.
4. Select **Save and Deploy**. Check the build log for the submodule checkout
   and the verified Pages output. Confirm the assigned hostname. A suffix on
   either hostname changes the partner identity. If that happens, correct the
   names or update the two site files and rebuild both projects before testing.
5. Return to **Workers & Pages** and repeat steps 1 through 4 with the same
   repository and Blood Bridge's column. Set the same version variables for
   previews if enabled. Previews reference the production partner origins.

See Cloudflare's [Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/),
[monorepo setup](https://developers.cloudflare.com/pages/configuration/monorepos/)
and [build image variables](https://developers.cloudflare.com/pages/configuration/build-image/).

## Post-deployment checks

- Open [Blood Bridge's manifest](https://blood-bridge-aqu.pages.dev/agent-manifest.json)
  and [Northgate's manifest](https://northgate-blood-centre.pages.dev/agent-manifest.json).
  Expect JSON at those exact addresses with HTTP 200 and public CORS. Check the
  router and peer origins. Verify the sample-data labels on both home pages.
- Inspect response headers for both home pages, both sandbox workers and the
  Northgate action bridge. The page CSP should allow only the trusted script
  hash and same-origin scripts. The sandbox worker has its own restrictive
  policy. The bridge must permit framing by the desk.
- Run the public checks from the repository root with no provider variables set.

```sh
node agentic-web/skills/agentify-website/scripts/check_partner.mjs https://northgate-blood-centre.pages.dev/northgate_blood_centre --origin https://blood-bridge-aqu.pages.dev
node agentic-web/conformance/check_site.mjs https://blood-bridge-aqu.pages.dev/
node agentic-web/conformance/check_site.mjs https://northgate-blood-centre.pages.dev/
```

- In a fresh browser open the console and Network tab. Run the guided demo.
  Cancel doctor review once. On the next attempt sign off, decline Northgate
  and check that no request was sent to it. Ask again and allow contact.
  Confirm stock, offers and ranking, then exit the demo. Check both sites at
  1440, 1024 and 390 px for errors or CSP violations.
- For a real provider setup, inspect the storage and request destinations
  privately. Verify no profile cookie exists and no request to either Pages
  host carries a provider key in headers, cookies, query strings or bodies.
  Only the chosen provider receives credentials. Do not export a HAR, log
  secrets, share screenshots of headers or paste the key into chat.

## Owner-only real-model checks

In a private zsh terminal use the following block. Input stays hidden.
The checker reads the Gemini key from the environment of each child process.
The manifest suggests Google AI Studio's OpenAI-compatible endpoint and
`gemini-3.5-flash-lite`. The checker controls its separate key probe.

```zsh
(
  set +x
  unset GOOGLE_KEY CONFORMANCE_GEMINI_API_KEY
  printf 'Google AI Studio key (hidden) '
  read -s GOOGLE_KEY </dev/tty || exit 1
  printf '\n'
  [[ -n "$GOOGLE_KEY" ]] || exit 1
  rc=0
  CONFORMANCE_GEMINI_API_KEY="$GOOGLE_KEY" node agentic-web/conformance/check_site.mjs https://blood-bridge-aqu.pages.dev/ || rc=1
  CONFORMANCE_GEMINI_API_KEY="$GOOGLE_KEY" node agentic-web/conformance/check_site.mjs https://northgate-blood-centre.pages.dev/ || rc=1
  unset GOOGLE_KEY CONFORMANCE_GEMINI_API_KEY
  exit "$rc"
)
```
