import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * The repository is public. Nothing tracked may hold a key, a token, an .env file, a
 * local path or personal details, and the build output and local files stay ignored.
 */

const root = new URL("..", import.meta.url).pathname;
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const tracked = git("ls-files", "-z").split("\0").filter(Boolean);

const SECRET =
  /gsk_[A-Za-z0-9]{20,}|\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}|AIza[0-9A-Za-z_-]{35}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|xox[bap]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const LOCAL = /\/Users\/[a-z]|\/private\/tmp\/|\/home\/[a-z]+\/|[A-Z]:\\Users\\/;
const PERSONAL = /@gmail\.com|Prepared for /i;

describe("the public repository", () => {
  it("pins the public agentic-web submodule used by a fresh build", () => {
    expect(git("ls-files", "--stage", "agentic-web")).toMatch(
      /^160000 [a-f0-9]{40} 0\tagentic-web/,
    );
    expect(readFileSync(root + ".gitmodules", "utf8")).toContain(
      "https://github.com/cognizant-ai-labs/agentic-web.git",
    );
  });

  it("tracks no .env file, PDF export, archive or build output", () => {
    const bad = tracked.filter((f) =>
      /(^|\/)\.env|\.pdf$|\.zip$|(^|\/)(dist|node_modules|zip_versions)\//.test(f),
    );
    expect(bad).toEqual([]);
  });

  it("holds no key, token, local path or personal detail in any tracked text file", () => {
    const found: string[] = [];
    for (const file of tracked) {
      if (file === "agentic-web" || file === "test/repo-hygiene.test.ts") continue;
      const text = readFileSync(root + file, "utf8");
      if (text.includes("\0")) continue;
      for (const [name, rule] of [
        ["secret", SECRET],
        ["local path", LOCAL],
        ["personal", PERSONAL],
      ] as const)
        if (rule.test(text)) found.push(`${name}: ${file}`);
    }
    expect(found).toEqual([]);
  });

  it("ignores .env files, build output, dependencies and local scratch files", () => {
    const paths = [
      ".env",
      ".env.local",
      "apps/blood-bridge/dist/index.html",
      "node_modules/x",
      "zip_versions/v1.zip",
      "apps/blood-bridge/public/agent-manifest.json",
      "debug.log",
      ".claude/settings.local.json",
      "docs/guide.pdf",
    ];
    const ignored = git("check-ignore", ...paths)
      .trim()
      .split("\n");
    expect(ignored).toEqual(paths);
  });

  it("has an MIT licence that names the Apache-2.0 runtime, and a README a visitor can follow", () => {
    const licence = readFileSync(root + "LICENSE", "utf8");
    expect(licence).toMatch(/^MIT License/);
    expect(licence).toContain("Apache License, Version 2.0");
    expect(readFileSync(root + "LICENSES/Apache-2.0.txt", "utf8")).toContain(
      "TERMS AND CONDITIONS FOR USE",
    );
    const readme = readFileSync(root + "README.md", "utf8");
    for (const text of [
      "Sample data. Not for clinical use.",
      "consent card",
      "https://blood-bridge-aqu.pages.dev",
      "https://northgate-blood-centre.pages.dev",
      "pnpm dev:desk",
    ])
      expect(readme).toContain(text);
  });
});
