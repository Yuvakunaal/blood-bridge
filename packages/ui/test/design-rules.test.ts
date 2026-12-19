import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * A guard for docs/design.md "Never do": it scans the ui package's source for the
 * effects the design rules ban, so they cannot slip in later.
 */
const SRC = join(import.meta.dirname, "..", "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

/** Code only: comments may name the banned effects to explain the rules. */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const SOURCES = files(SRC).map((path) => ({
  path: path.slice(SRC.length + 1),
  text: withoutComments(readFileSync(path, "utf8")),
}));

const BANNED: ReadonlyArray<[string, RegExp]> = [
  ["gradients", /gradient/i],
  ["blur or glass effects", /\bblur\b|backdrop-/],
  ["glow or neon", /\bglow\b|neon|drop-shadow/i],
  ["looping or decorative animation", /animate-(pulse|bounce|spin|ping)|infinite/],
  ["large decorative shadows", /shadow-(md|lg|xl|2xl)/],
  ["uppercase tracked labels", /\buppercase\b|tracking-(wide|wider|widest)/],
  ["oversized headings", /text-([2-9]xl|xl)\b/],
  ["emoji", /\p{Extended_Pictographic}/u],
];

describe("docs/design.md rules in the ui package", () => {
  it("finds the source files", () => {
    expect(SOURCES.length).toBeGreaterThan(10);
  });

  it.each(BANNED)("no %s", (_rule, pattern) => {
    const offenders = SOURCES.filter(({ text }) => pattern.test(text)).map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("icons come from Lucide only, through the shared size and stroke", () => {
    for (const { path, text } of SOURCES) {
      if (/size=\{\d+\}|strokeWidth=\{\d/.test(text)) {
        expect(path).toBe("lib/icon.tsx");
      }
    }
  });

  it("the default Tailwind palette is switched off, so colour can only carry meaning", () => {
    const tokens = SOURCES.find(({ path }) => path === "tokens.css")!.text;
    expect(tokens).toContain("--color-*: initial;");
  });
});
