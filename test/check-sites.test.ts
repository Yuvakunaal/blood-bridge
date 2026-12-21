import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { it, expect, afterEach, beforeEach } from "vitest";
import { SiteConfigSchema } from "../packages/schemas/src/index.js";
import desk from "../sites/blood-bridge.json";
import bank from "../sites/northgate.json";
// @ts-expect-error Plain Node build script.
import { loadSites } from "../scripts/lib/sites.mjs";
let dir: string;
const copy = {
  ...bank,
  id: "westgate",
  origins: { local: "http://localhost:8084", prod: "https://westgate.example" },
  database: { binding: "WEST_DB", name: "westgate" },
  unitPrefix: "WGB",
  holdPrefix: "WGH",
  networkName: "westgate_bank",
};
function write(name: string, value: unknown) {
  writeFileSync(path.join(dir, name + ".json"), JSON.stringify(value));
}
function check(patch: object = {}) {
  write(copy.id, { ...copy, ...patch });
  return loadSites(dir, SiteConfigSchema);
}
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "bb-sites-"));
  write(desk.id, desk);
  write(bank.id, bank);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
it("validates a copied bank without changing the existing template", () =>
  expect(check().banks).toEqual([bank, copy]));
it.each([
  ["id", { id: bank.id }],
  ["networkName", { networkName: desk.networkName }],
  ["database.binding", { database: { ...copy.database, binding: bank.database.binding } }],
  ["database.name", { database: { ...copy.database, name: bank.database.name } }],
  ["holdPrefix", { holdPrefix: bank.holdPrefix }],
  ["unitPrefix", { unitPrefix: bank.unitPrefix }],
  ["unitPrefix", { unitPrefix: bank.holdPrefix }],
  ["origins.local", { origins: { ...copy.origins, local: desk.origins.local } }],
  [
    "origins.prod",
    { origins: { ...copy.origins, prod: bank.origins.prod.toUpperCase() + ":443/" } },
  ],
  ["origins.local", { origins: { ...copy.origins, local: bank.origins.prod } }],
] as const)("identifies both files on duplicate %s", (field, patch) => {
  expect(() => check(patch)).toThrow(
    "sites/westgate.json: duplicate " + field + " conflicts with sites/",
  );
});
it("identifies missing seed data", () =>
  expect(() => check({ seed: undefined })).toThrow("sites/westgate.json: seed"));
it("rejects invalid JSON with its filename", () => {
  writeFileSync(path.join(dir, "bad.json"), "{");
  expect(() => check()).toThrow("sites/bad.json");
});
