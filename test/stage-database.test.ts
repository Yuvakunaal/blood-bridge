import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vitest";
// @ts-expect-error Plain Node build script.
import { stageDatabase } from "../scripts/northgate-d1.mjs";
import northgate from "../sites/northgate.json";

/*
 * Each build stages a bank's migrations for Wrangler. A migration removed from the source
 * (or written there by another branch's build) must never be applied from a stale copy.
 */
const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bb-stage-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("stages exactly the source migrations, so a removed one is never applied", () => {
  const source = temp();
  const stagingRoot = temp();
  cpSync(path.join(import.meta.dirname, "..", "apps", "blood-bank", "migrations"), source, {
    recursive: true,
  });
  writeFileSync(path.join(source, "0099_removed.sql"), "CREATE TABLE removed_marker (x INTEGER);");
  stageDatabase(northgate, { stagingRoot, source });
  const staged = path.join(stagingRoot, "northgate", "migrations");
  expect(readdirSync(staged)).toContain("0099_removed.sql");

  // The migration is removed from the source, and the bank is staged again.
  rmSync(path.join(source, "0099_removed.sql"));
  stageDatabase(northgate, { stagingRoot, source });
  expect(readdirSync(staged).sort()).toEqual(readdirSync(source).sort());

  // Applying everything staged, as Wrangler does, never runs the removed migration.
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(staged).sort())
    db.exec(readFileSync(path.join(staged, file), "utf8"));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  expect(tables.map((t) => (t as { name: string }).name)).not.toContain("removed_marker");
  expect(tables.map((t) => (t as { name: string }).name)).toContain("holds");
});
