import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("expands the canonical partner rules into bridge_desk within the instruction limit", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const upstream = read("../agentic-web/skills/agentify-website/templates/network.hocon");
  const desk = read("../apps/blood-bridge/agent/blood_bridge.hocon.tmpl");
  const block = (source: string, key: string) => {
    const match = source.match(new RegExp(`"${key}":\\s*"""([\\s\\S]*?)"""`));
    if (!match) throw new Error("Missing " + key);
    return match[1]!;
  };
  const canonical = block(upstream, "partner_rules").replace(
    "website_<read_action>",
    "website_get_desk_state",
  );
  expect(block(desk, "partner_rules")).toBe(canonical);
  const instructions = block(desk.split('"name": "bridge_desk"')[1]!, "instructions");
  const expanded = instructions.replace(/\{(\w+)\}/g, (_, key: string) =>
    key === "site_name" ? "Blood Bridge" : block(desk, key),
  );
  expect(expanded).toContain(canonical);
  expect(expanded.length).toBeLessThan(5000);
});
