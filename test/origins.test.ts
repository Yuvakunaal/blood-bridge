import { expect, it } from "vitest";
import desk from "../sites/blood-bridge.json";
import bank from "../sites/northgate.json";

it("keeps the two Pages sites on distinct HTTPS origins and preserves local checks", () => {
  expect(desk.origins).toEqual({
    local: "http://127.0.0.1:8090",
    prod: "https://blood-bridge-aqu.pages.dev",
  });
  expect(bank.origins).toEqual({
    local: "http://localhost:8081",
    prod: "https://northgate-blood-centre.pages.dev",
  });
});

it("documents both build commands and the exact production manifests", async () => {
  const { readFileSync } = await import("node:fs");
  const guide = readFileSync(new URL("../docs/deployment.md", import.meta.url), "utf8");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const [key, site] of [
    ["bridge", desk],
    ["northgate", bank],
  ] as const) {
    const command = "build:pages:" + key;
    expect(pkg.scripts[command]).toContain("scripts/build-pages.mjs " + site.id);
    expect(guide).toContain("pnpm " + command);
    expect(guide).toContain(site.origins.prod + "/agent-manifest.json");
  }
});
